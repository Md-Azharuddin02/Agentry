import { setTimeout as sleep } from 'node:timers/promises';
import type { EnrollmentDetail, Message, Ok, Sequence, TimelineEvent } from '@agentry/shared';
import { firstStep } from '@agentry/shared/workflow';
import { Router } from 'express';
import { z } from 'zod';
import { channels } from '../../channels/index.js';
import { type Recipient, SendError } from '../../channels/types.js';
import { many, one, pool } from '../../db/pool.js';
import { addEvent, setStatus } from '../../engine/progress.js';
import { AppError, idParam, invalid, missing, parseBody } from '../../http/errors.js';
import { userOf } from '../../http/requireUser.js';
import { MESSAGE } from '../streamers/streamers.routes.js';

const ok: Ok = { ok: true };
const Resume = z.object({ step_id: z.string().max(40).optional() });
/** How long a stalled database may hold up a reply. After that the teammate may have given up and be trying again. */
const STALL_MS = 5000;
const bodyError = 'Write a message first.';
const Reply = z.object({
  channel: z.enum(['discord', 'email'], { error: 'Choose email or Discord.' }),
  body: z.string({ error: bodyError }).trim().min(1, bodyError).max(4000, 'Keep messages under 4,000 characters.'),
  subject: z.string().trim().max(200, 'Keep email subjects under 200 characters.').optional(),
});

async function mustExist(id: number): Promise<number> {
  if (!(await one('SELECT 1 FROM enrollments WHERE id = $1', [id]))) throw missing('Streamer');
  return id;
}

export const enrollmentsRoutes = Router()
  .get('/enrollments/:id', async (req, res) => {
    const id = idParam(req, 'Streamer');
    const [row, messages, events] = await Promise.all([
      one<Omit<EnrollmentDetail, 'messages' | 'events'>>(
        `SELECT e.id, e.status, e.step_id, e.next_run_at, e.updated_at, e.streamer_id, s.name, s.email, s.discord_id,
           s.discord_handle, s.notes, c.name AS campaign_name, c.sequence
         FROM enrollments e JOIN streamers s ON s.id = e.streamer_id JOIN campaigns c ON c.id = e.campaign_id
         WHERE e.id = $1`,
        [id],
      ),
      many<Message>(
        `SELECT ${MESSAGE} FROM messages m WHERE m.enrollment_id = $1 AND m.status <> 'pending' ORDER BY m.created_at, m.id`,
        [id],
      ),
      many<TimelineEvent>('SELECT id, text, created_at FROM events WHERE enrollment_id = $1 ORDER BY created_at, id', [
        id,
      ]),
    ]);
    if (!row) throw missing('Streamer');
    res.json({ ...row, messages, events } satisfies EnrollmentDetail);
  })
  .post('/enrollments/:id/complete', async (req, res) => {
    const id = await mustExist(idParam(req, 'Streamer'));
    await setStatus(id, 'completed', `Goal reached: marked by ${userOf(res).name}`);
    res.json(ok);
  })
  .post('/enrollments/:id/stop', async (req, res) => {
    const id = await mustExist(idParam(req, 'Streamer'));
    await setStatus(id, 'stopped', `Stopped by ${userOf(res).name}`);
    res.json(ok);
  })
  .post('/enrollments/:id/resume', async (req, res) => {
    const id = idParam(req, 'Streamer');
    const { step_id } = parseBody(Resume, req.body ?? {});
    const e = await one<{ step_id: string | null; sequence: Sequence }>(
      'SELECT e.step_id, c.sequence FROM enrollments e JOIN campaigns c ON c.id = e.campaign_id WHERE e.id = $1',
      [id],
    );
    if (!e) throw missing('Streamer');
    const wanted = step_id ?? e.step_id ?? firstStep(e.sequence)?.id;
    if (!e.sequence.steps.some((s) => s.id === wanted)) throw invalid('Pick a step to continue from');
    await pool.query(
      `UPDATE enrollments SET status = 'active', step_id = $2, next_run_at = now(), attempts = 0,
         goal_at = CASE WHEN status = 'completed' THEN NULL ELSE goal_at END,
         error = NULL, error_detail = NULL, updated_at = now() WHERE id = $1`,
      [id, wanted],
    );
    await addEvent(id, `Resumed by ${userOf(res).name}`);
    res.json(ok);
  })
  .post('/enrollments/:id/reply', async (req, res) => {
    const started = Date.now();
    const id = idParam(req, 'Streamer');
    const { channel, body, subject } = parseBody(Reply, req.body);
    const to = await one<Recipient & { unsubscribed_at: string | null }>(
      `SELECT s.id, s.name, s.email, s.discord_id, s.discord_handle, s.unsubscribed_at
       FROM enrollments e JOIN streamers s ON s.id = e.streamer_id WHERE e.id = $1`,
      [id],
    );
    if (!to) throw missing('Streamer');
    if (channel === 'email' && to.unsubscribed_at)
      throw new AppError('CONFLICT', `${to.name} unsubscribed, so Agentry can't email them.`);
    const adapter = channels[channel];
    const name = channel === 'email' ? 'email' : 'Discord';
    if (!adapter) throw new AppError('CHANNEL_ERROR', `Couldn't send: ${name} is not set up yet.`);

    const last = await one<{ subject: string | null; external_id: string | null }>(
      `SELECT subject, external_id FROM messages WHERE enrollment_id = $1 AND channel = $2 AND external_id IS NOT NULL
       ORDER BY created_at DESC LIMIT 1`,
      [id, channel],
    );
    const line = subject || `Re: ${last?.subject?.replace(/^(re:\s*)+/i, '') || 'your message'}`;
    // Saved before it goes out: if the database is down, nothing is sent and trying again is safe.
    const saved = await one<{ id: number }>(
      `INSERT INTO messages (enrollment_id, streamer_id, channel, direction, status, subject, body, sent_by)
       VALUES ($1, $2, $3, 'out', 'pending', $4, $5, $6) RETURNING id`,
      [id, to.id, channel, channel === 'email' ? line : null, body, userOf(res).id],
    );
    let externalId: string;
    try {
      if (Date.now() - started > STALL_MS) throw new SendError('the database was too slow, please try again');
      externalId = await adapter.send(to, {
        body,
        subject: channel === 'email' ? line : undefined,
        inReplyTo: last?.external_id ?? undefined,
      });
    } catch (e) {
      await pool
        .query('DELETE FROM messages WHERE id = $1', [saved?.id])
        .catch((error) => console.error('unsent reply was not removed', error));
      if (!(e instanceof SendError)) console.error(`reply to enrollment ${id} failed`, e);
      throw new AppError('CHANNEL_ERROR', `Couldn't send: ${e instanceof SendError ? e.message : 'please try again'}.`);
    }
    // It has gone out, so an error or a long wait from here on would only make them send it twice.
    const record = async () => {
      await pool.query("UPDATE messages SET status = 'sent', external_id = $2, created_at = now() WHERE id = $1", [
        saved?.id,
        externalId,
      ]);
      // Only what came in before this reply: anything newer still needs an answer.
      await pool.query("UPDATE messages SET handled = true WHERE enrollment_id = $1 AND direction = 'in' AND id < $2", [
        id,
        saved?.id,
      ]);
      // Answered by a person, so the next branch shouldn't react to the old reply.
      await pool.query(
        `UPDATE enrollments SET updated_at = now(), last_intent = CASE WHEN EXISTS
           (SELECT 1 FROM messages WHERE enrollment_id = $1 AND direction = 'in' AND id > $2) THEN last_intent END
         WHERE id = $1`,
        [id, saved?.id],
      );
    };
    const recorded = record().catch((e) => console.error(`reply to enrollment ${id} was sent but not recorded`, e));
    await Promise.race([recorded, sleep(STALL_MS, undefined, { ref: false })]);
    res.json(ok);
  });
