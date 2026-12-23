import type { EnrollmentStatus, Intent, Sequence } from '@agentry/shared';
import { replyEndsWait } from '@agentry/shared/workflow';
import { readReply } from '../ai/replies.js';
import type { InboundMessage } from '../channels/types.js';
import { one, pool } from '../db/pool.js';
import { addEvent, reachGoal, setStatus } from './progress.js';

/** Stores a reply and acts on it (ARCHITECTURE.md §6.2). Mail from anyone who isn't a streamer is ignored. */
export async function handleInbound(msg: InboundMessage): Promise<void> {
  const streamer = await one<{ id: number }>(
    msg.channel === 'email'
      ? 'SELECT id FROM streamers WHERE email = $1'
      : `SELECT id FROM streamers WHERE discord_id = $1 OR (discord_id IS NULL AND lower(discord_handle) = lower($2))
         ORDER BY discord_id NULLS LAST LIMIT 1`,
    msg.channel === 'email' ? [msg.email?.toLowerCase()] : [msg.discordId, msg.discordHandle],
  );
  if (!streamer) return;
  // Our own email, when the mailbox belongs to someone we wrote to.
  if (await one("SELECT 1 FROM messages WHERE direction = 'out' AND external_id = $1", [msg.externalId])) return;
  if (msg.discordId)
    await pool.query('UPDATE streamers SET discord_id = $2 WHERE id = $1', [streamer.id, msg.discordId]);

  // The conversation it answers, else the one still going on, else the latest.
  const e = await one<{ id: number; status: EnrollmentStatus; step_id: string | null; sequence: Sequence }>(
    `SELECT e.id, e.status, e.step_id, c.sequence FROM enrollments e JOIN campaigns c ON c.id = e.campaign_id
     WHERE e.streamer_id = $1
     ORDER BY EXISTS (SELECT 1 FROM messages WHERE enrollment_id = e.id AND external_id = ANY($2)) DESC,
       e.status IN ('active', 'needs_human') DESC,
       (SELECT max(created_at) FROM messages WHERE enrollment_id = e.id AND direction = 'out') DESC NULLS LAST, e.id DESC
     LIMIT 1`,
    [streamer.id, [msg.inReplyTo, ...(msg.references ?? [])].filter(Boolean)],
  );
  // Postgres can't store the NUL character.
  const clean = (text: string) => text.replaceAll('\0', '');
  const body = clean(msg.body);
  const { intent, summary } = await readReply({ text: body, automatic: msg.automatic });
  const stored = await one(
    `INSERT INTO messages (enrollment_id, streamer_id, channel, direction, subject, body, external_id, intent, summary, handled)
     VALUES ($1, $2, $3, 'in', $4, $5, $6, $7, $8, $9)
     ON CONFLICT (channel, external_id) WHERE direction = 'in' DO NOTHING RETURNING id`,
    [
      e?.id ?? null,
      streamer.id,
      msg.channel,
      msg.subject ? clean(msg.subject) : null,
      body,
      msg.externalId,
      intent,
      summary,
      intent === 'out_of_office',
    ],
  );
  if (stored && e) await react(e, intent);
}

async function react(
  e: { id: number; status: EnrollmentStatus; step_id: string | null; sequence: Sequence },
  intent: Intent,
): Promise<void> {
  // Finished streamers still show up in the inbox, but a late reply doesn't restart anything.
  if (!['active', 'needs_human', 'ended'].includes(e.status) || intent === 'out_of_office') return;
  if (intent === 'goal_done') return reachGoal(e.id, 'Goal reached: they said so');
  if (intent === 'not_interested') return setStatus(e.id, 'stopped', 'Stopped: they said no');

  const step = e.sequence.steps.find((s) => s.id === e.step_id);
  const endWait = step?.type === 'wait' && replyEndsWait(e.sequence, step);
  await pool.query(
    `UPDATE enrollments SET last_intent = $2, updated_at = now(),
       next_run_at = CASE WHEN status = 'active' AND $3 THEN now() ELSE next_run_at END WHERE id = $1`,
    [e.id, intent, endWait],
  );
  if (intent === 'question' && e.status !== 'needs_human')
    await setStatus(e.id, 'needs_human', 'Waiting for a person: their reply needs an answer');
  else if (intent === 'interested') await addEvent(e.id, 'They sound interested');
}
