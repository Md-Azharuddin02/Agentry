import { randomBytes } from 'node:crypto';
import type { Campaign, CampaignRow, Channel, EnrollmentRow, Ok, Sequence } from '@agentry/shared';
import { firstStep, usesVariable } from '@agentry/shared/workflow';
import { Router } from 'express';
import { z } from 'zod';
import { type DraftContext, draftWorkflow } from '../../ai/draft.js';
import { channels } from '../../channels/index.js';
import { features } from '../../config/env.js';
import { many, one, pool, transaction } from '../../db/pool.js';
import { AppError, idParam, invalid, missing, parseBody } from '../../http/errors.js';
import { userOf } from '../../http/requireUser.js';
import { ImportBody, importStreamers } from './import.js';

const nameError = 'Enter a campaign name of up to 120 characters.';
const linkError = 'Enter the full goal link, starting with https://';
const fields = {
  name: z.string({ error: nameError }).trim().min(1, nameError).max(120, nameError),
  goal: z.string().trim().max(500, 'Keep the goal under 500 characters.').optional(),
  goal_link: z
    .string()
    .trim()
    .max(2000, linkError)
    .refine((v) => v === '' || (/^https?:\/\//.test(v) && URL.canParse(v)), linkError)
    .optional(),
};
const NewCampaign = z.object(fields);
const CampaignPatch = z.object({ ...fields, name: fields.name.optional(), owner_id: z.int().nullable().optional() });
const descriptionError = 'Describe the workflow in 10 to 4,000 characters.';
const DraftBody = z.object({
  description: z.string({ error: descriptionError }).trim().min(10, descriptionError).max(4000, descriptionError),
});

const SELECT = `
  SELECT c.id, c.name, c.goal, c.goal_link, c.status, c.created_at, c.sequence, c.webhook_token,
    CASE WHEN u.id IS NOT NULL THEN json_build_object('id', u.id, 'name', u.name) END AS owner, e.*
  FROM campaigns c
  LEFT JOIN users u ON u.id = c.owner_id
  CROSS JOIN LATERAL (
    SELECT max(updated_at) AS last_activity_at, count(*)::int AS total,
      count(*) FILTER (WHERE status = 'completed')::int AS completed,
      count(*) FILTER (WHERE status = 'active')::int AS in_progress,
      count(*) FILTER (WHERE status = 'needs_human')::int AS needs_human,
      count(*) FILTER (WHERE status IN ('stopped', 'ended', 'failed'))::int AS dropped
    FROM enrollments WHERE campaign_id = c.id
  ) e`;

export const channelsOf = ({ steps }: Sequence): Channel[] => [
  ...new Set(steps.flatMap((s) => (s.type === 'message' ? [s.channel] : []))),
];

export async function getCampaign(id: number): Promise<Campaign> {
  const row = await one<Omit<Campaign, 'channels'>>(`${SELECT} WHERE c.id = $1`, [id]);
  if (!row) throw missing('Campaign');
  return { ...row, channels: channelsOf(row.sequence) };
}

/** Everything that would make a launched campaign send nothing, or something broken. */
function checkLaunch(c: Campaign, onboarding: boolean): void {
  if (!firstStep(c.sequence)) throw invalid(`${c.name} has no published workflow yet, so it can't be launched.`);
  if (c.channels.includes('discord') && !channels.discord)
    throw invalid('The plan sends Discord messages, but the Discord bot is not set up yet');
  if (c.channels.includes('email') && !channels.email)
    throw invalid('The plan sends emails, but email is not set up yet');
  const uses = (name: string) => c.sequence.steps.some((s) => s.type === 'message' && usesVariable(s, name));
  if (uses('goal_link') && !c.goal_link)
    throw invalid('A message includes the goal link, but this campaign has none yet.');
  if (uses('onboarding_link') && !onboarding)
    throw invalid('A message includes the onboarding link, but onboarding is turned off for this campaign.');
}

export const campaignsRoutes = Router()
  .get('/campaigns', async (_req, res) => {
    const rows = await many<Omit<Campaign, 'channels'>>(`${SELECT} ORDER BY c.created_at DESC, c.id DESC`);
    res.json(
      rows.map(({ sequence, goal_link: _link, webhook_token: _token, ...row }) => ({
        ...row,
        channels: channelsOf(sequence),
      })) satisfies CampaignRow[],
    );
  })
  .post('/campaigns', async (req, res) => {
    const { name, goal = '', goal_link = '' } = parseBody(NewCampaign, req.body);
    const row = await one<{ id: number }>(
      'INSERT INTO campaigns (name, goal, goal_link, webhook_token, owner_id) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [name, goal, goal_link, randomBytes(18).toString('base64url'), userOf(res).id],
    );
    res.json(await getCampaign(row?.id ?? 0));
  })
  .get('/campaigns/:id', async (req, res) => {
    res.json(await getCampaign(idParam(req, 'Campaign')));
  })
  .patch('/campaigns/:id', async (req, res) => {
    const id = idParam(req, 'Campaign');
    const patch = parseBody(CampaignPatch, req.body);
    if (patch.owner_id && !(await one('SELECT 1 FROM users WHERE id = $1 AND removed_at IS NULL', [patch.owner_id])))
      throw invalid('Choose an owner from your team.');
    await pool.query(
      `UPDATE campaigns SET name = coalesce($2, name), goal = coalesce($3, goal), goal_link = coalesce($4, goal_link),
         owner_id = CASE WHEN $5 THEN $6 ELSE owner_id END WHERE id = $1`,
      [id, patch.name, patch.goal, patch.goal_link, patch.owner_id !== undefined, patch.owner_id],
    );
    res.json(await getCampaign(id));
  })
  .delete('/campaigns/:id', async (req, res) => {
    const { rowCount } = await pool.query('DELETE FROM campaigns WHERE id = $1', [idParam(req, 'Campaign')]);
    if (!rowCount) throw missing('Campaign');
    res.json({ ok: true } satisfies Ok);
  })
  .post('/campaigns/:id/launch', async (req, res) => {
    const id = idParam(req, 'Campaign');
    const campaign = await getCampaign(id);
    const setup = await one("SELECT 1 FROM campaigns WHERE id = $1 AND (onboarding->>'enabled')::boolean", [id]);
    checkLaunch(campaign, Boolean(setup));
    await transaction(async (db) => {
      await db.query("UPDATE campaigns SET status = 'active' WHERE id = $1", [id]);
      await db.query(
        `UPDATE enrollments SET step_id = $2, next_run_at = now(), updated_at = now()
         WHERE campaign_id = $1 AND status = 'active' AND step_id IS NULL`,
        [id, firstStep(campaign.sequence)?.id],
      );
    });
    res.json(await getCampaign(id));
  })
  .post('/campaigns/:id/pause', async (req, res) => {
    const id = idParam(req, 'Campaign');
    await pool.query("UPDATE campaigns SET status = 'paused' WHERE id = $1", [id]);
    res.json(await getCampaign(id));
  })
  .post('/campaigns/:id/draft', async (req, res) => {
    const { id, name, goal, goal_link } = await getCampaign(idParam(req, 'Campaign'));
    if (!features.ai)
      throw new AppError('AI_UNAVAILABLE', "AI drafting isn't set up yet. You can build the workflow by hand.");
    const { description } = parseBody(DraftBody, req.body);
    const more = await one<Pick<DraftContext, 'organization' | 'onboarding'>>(
      'SELECT c.onboarding, g.name AS organization FROM campaigns c CROSS JOIN organization g WHERE c.id = $1',
      [id],
    );
    if (!more) throw missing('Campaign');
    res.json(await draftWorkflow(description, { name, goal, goal_link, ...more }));
  })
  .post('/campaigns/:id/streamers', async (req, res) => {
    const id = idParam(req, 'Campaign');
    res.json(await importStreamers(id, parseBody(ImportBody, req.body).rows));
  })
  .get('/campaigns/:id/enrollments', async (req, res) => {
    const { id } = await getCampaign(idParam(req, 'Campaign'));
    res.json(
      await many<EnrollmentRow>(
        `SELECT e.id, e.status, e.step_id, e.next_run_at, e.updated_at, e.streamer_id,
           s.name, s.email, s.discord_id, s.discord_handle, m.*
         FROM enrollments e JOIN streamers s ON s.id = e.streamer_id
         CROSS JOIN LATERAL (
           SELECT max(created_at) FILTER (WHERE direction = 'in') AS last_reply_at,
             count(*) FILTER (WHERE direction = 'out' AND status = 'sent')::int AS sent_count
           FROM messages WHERE enrollment_id = e.id
         ) m
         WHERE e.campaign_id = $1 ORDER BY e.id`,
        [id],
      ),
    );
  });
