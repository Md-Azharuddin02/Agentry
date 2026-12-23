import type { Comment, Message, Participation, StreamerDetail, StreamerRow, TimelineEvent } from '@agentry/shared';
import { Router } from 'express';
import { z } from 'zod';
import { many, one, pool } from '../../db/pool.js';
import { HAS_ONBOARDING, JOIN_ONBOARDING, STATUS } from '../../engine/onboarding.js';
import { AppError, idParam, invalid, missing, parseBody } from '../../http/errors.js';
import { userOf } from '../../http/requireUser.js';
import { discordFields } from '../campaigns/import.js';

/** Message columns the API returns. Always filter out `pending`: those are still being sent. */
export const MESSAGE = `m.id, m.enrollment_id, m.streamer_id, m.channel, m.direction, m.status, m.step_id, m.subject,
  m.body, m.intent, m.summary, m.handled, m.sent_by, m.created_at`;

const StreamerPatch = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(200, 'Use a shorter name.').optional(),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .refine((v) => v === '' || z.email().safeParse(v).success, 'Enter a valid email address.')
    .optional(),
  discord: z.string().trim().max(100, 'Enter a Discord username or user id.').optional(),
  notes: z.string().trim().max(5000, 'Keep notes under 5,000 characters.').optional(),
});
const commentError = 'Write a comment first.';
const CommentBody = z.object({
  body: z
    .string({ error: commentError })
    .trim()
    .min(1, commentError)
    .max(5000, 'Keep comments under 5,000 characters.'),
});

async function getStreamer(id: number): Promise<StreamerDetail> {
  const [streamer, participations, messages, events, comments] = await Promise.all([
    one<Omit<StreamerDetail, 'participations' | 'messages' | 'events' | 'comments'>>(
      'SELECT id, name, email, discord_id, discord_handle, notes, created_at, unsubscribed_at FROM streamers WHERE id = $1',
      [id],
    ),
    many<Participation>(
      `SELECT e.id AS enrollment_id, c.id AS campaign_id, c.name AS campaign_name, e.status, e.step_id, e.next_run_at, c.sequence,
         CASE WHEN ${HAS_ONBOARDING} THEN ${STATUS} END AS onboarding
       FROM enrollments e JOIN campaigns c ON c.id = e.campaign_id ${JOIN_ONBOARDING}
       WHERE e.streamer_id = $1 ORDER BY e.updated_at DESC`,
      [id],
    ),
    many<Message>(
      `SELECT ${MESSAGE} FROM messages m WHERE m.streamer_id = $1 AND m.status <> 'pending' ORDER BY m.created_at, m.id`,
      [id],
    ),
    many<TimelineEvent & { enrollment_id: number }>(
      `SELECT v.id, v.enrollment_id, v.text, v.created_at FROM events v JOIN enrollments e ON e.id = v.enrollment_id
       WHERE e.streamer_id = $1 ORDER BY v.created_at, v.id`,
      [id],
    ),
    many<Comment>(
      `SELECT c.id, c.body, c.created_at, json_build_object('id', u.id, 'name', u.name) AS author
       FROM comments c JOIN users u ON u.id = c.author_id WHERE c.streamer_id = $1 ORDER BY c.created_at, c.id`,
      [id],
    ),
  ]);
  if (!streamer) throw missing('Streamer');
  return { ...streamer, participations, messages, events, comments };
}

export const streamersRoutes = Router()
  .get('/streamers', async (_req, res) => {
    res.json(
      await many<StreamerRow>(
        `SELECT s.id, s.name, s.email, s.discord_id, s.discord_handle, e.status, coalesce(e.campaigns, '[]') AS campaigns, m.*
         FROM streamers s
         CROSS JOIN LATERAL (
           SELECT (array_agg(e.status ORDER BY e.updated_at DESC))[1] AS status,
             json_agg(json_build_object('id', c.id, 'name', c.name) ORDER BY e.updated_at DESC) AS campaigns
           FROM enrollments e JOIN campaigns c ON c.id = e.campaign_id WHERE e.streamer_id = s.id
         ) e
         CROSS JOIN LATERAL (
           SELECT max(created_at) FILTER (WHERE direction = 'out') AS last_contact_at,
             max(created_at) FILTER (WHERE direction = 'in') AS last_reply_at
           FROM messages WHERE streamer_id = s.id AND status = 'sent'
         ) m
         ORDER BY s.id`,
      ),
    );
  })
  .get('/streamers/:id', async (req, res) => {
    res.json(await getStreamer(idParam(req, 'Streamer')));
  })
  .patch('/streamers/:id', async (req, res) => {
    const id = idParam(req, 'Streamer');
    const patch = parseBody(StreamerPatch, req.body);
    const now = await getStreamer(id);
    const email = patch.email === undefined ? now.email : patch.email || null;
    // The bot looks up the id behind a username; saving the same username again must not lose it.
    const same =
      patch.discord?.replace(/^@/, '').toLowerCase() === (now.discord_handle ?? now.discord_id)?.toLowerCase();
    const discord = patch.discord === undefined || same ? now : discordFields(patch.discord);
    if (!email && !discord.discord_id && !discord.discord_handle)
      throw invalid('Keep an email or a Discord name, so this streamer can be contacted.');
    if (email && (await one('SELECT 1 FROM streamers WHERE email = $1 AND id <> $2', [email, id])))
      throw new AppError('CONFLICT', 'Another streamer already uses that email.');
    await pool.query(
      `UPDATE streamers SET name = coalesce($2, name), email = $3, discord_id = $4, discord_handle = $5,
         notes = coalesce($6, notes) WHERE id = $1`,
      [id, patch.name, email, discord.discord_id, discord.discord_handle, patch.notes],
    );
    res.json(await getStreamer(id));
  })
  .post('/streamers/:id/comments', async (req, res) => {
    const id = idParam(req, 'Streamer');
    const { body } = parseBody(CommentBody, req.body);
    const { id: author, name } = userOf(res);
    const row = await one<Omit<Comment, 'author'>>(
      `INSERT INTO comments (streamer_id, author_id, body) SELECT id, $2, $3 FROM streamers WHERE id = $1
       RETURNING id, body, created_at`,
      [id, author, body],
    );
    if (!row) throw missing('Streamer');
    res.json({ ...row, author: { id: author, name } } satisfies Comment);
  });
