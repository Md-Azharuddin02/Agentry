import type { Sequence, WorkflowDetail, WorkflowRow } from '@agentry/shared';
import { findProblems, inOrder, openInEditor, sameBehaviour } from '@agentry/shared/workflow';
import { Router } from 'express';
import { many, one, pool, transaction } from '../../db/pool.js';
import { AppError, idParam, invalid, missing, parseBody } from '../../http/errors.js';
import { channelsOf } from '../campaigns/campaigns.routes.js';
import { EditedAt, SequenceBody } from './schema.js';

type Row = Pick<WorkflowRow, 'campaign_id' | 'name' | 'campaign_status' | 'published_at' | 'edited_at'> & {
  goal_link: string;
  sequence: Sequence;
  draft: Sequence;
};
const SELECT = `SELECT id AS campaign_id, name, status AS campaign_status, published_at, edited_at, goal_link, sequence, draft
  FROM campaigns`;

const toRow = ({ sequence, draft, goal_link: _link, ...row }: Row): WorkflowRow => ({
  ...row,
  steps: draft.steps.filter((s) => s.type !== 'trigger' && s.type !== 'stop').length,
  channels: channelsOf(draft),
  has_changes: !sameBehaviour(draft, sequence),
});

async function getWorkflow(id: number): Promise<WorkflowDetail> {
  const row = await one<Row & { in_progress: number }>(
    `SELECT w.*, (SELECT count(*)::int FROM enrollments e
       WHERE e.campaign_id = w.campaign_id AND e.status = 'active' AND e.step_id IS NOT NULL) AS in_progress
     FROM (${SELECT} WHERE id = $1) w`,
    [id],
  );
  if (!row) throw missing('Campaign');
  return { ...toRow(row), goal_link: row.goal_link, in_progress: row.in_progress, draft: row.draft };
}

export const workflowsRoutes = Router()
  .get('/workflows', async (_req, res) => {
    res.json((await many<Row>(`${SELECT} ORDER BY created_at DESC, id DESC`)).map(toRow));
  })
  .get('/campaigns/:id/workflow', async (req, res) => {
    res.json(await getWorkflow(idParam(req, 'Campaign')));
  })
  .put('/campaigns/:id/workflow', async (req, res) => {
    const id = idParam(req, 'Campaign');
    const draft = parseBody(SequenceBody, req.body);
    const { edited_at } = parseBody(EditedAt, req.body);
    // JavaScript dates have no microseconds. The same save arriving twice is no conflict.
    const { rows } = await pool.query<{ edited_at: Date }>(
      `UPDATE campaigns SET draft = $2, edited_at = now() WHERE id = $1
         AND ($3 OR draft = $2 OR date_trunc('milliseconds', edited_at) IS NOT DISTINCT FROM $4::timestamptz)
       RETURNING edited_at`,
      [id, draft, edited_at === undefined, edited_at ?? null],
    );
    const now = await getWorkflow(id);
    if (!rows[0]) throw new AppError('CONFLICT', 'Someone else changed this workflow while you were editing it.');
    res.json({ ...now, edited_at: rows[0].edited_at });
  })
  .post('/campaigns/:id/workflow/publish', async (req, res) => {
    const id = idParam(req, 'Campaign');
    await transaction(async (db) => {
      const { rows } = await db.query<{ draft: Sequence }>('SELECT draft FROM campaigns WHERE id = $1 FOR UPDATE', [
        id,
      ]);
      if (!rows[0]) throw missing('Campaign');
      const draft = openInEditor(rows[0].draft);
      const problems = findProblems(draft);
      if (problems.length) throw invalid(problems.map((p) => p.message).join('\n'));
      const published = inOrder(draft);
      await db.query('UPDATE campaigns SET draft = $2, sequence = $2, published_at = now() WHERE id = $1', [
        id,
        published,
      ]);
      await db.query(
        `WITH paused AS (
           UPDATE enrollments SET status = 'needs_human', step_id = NULL, next_run_at = NULL, updated_at = now()
           WHERE campaign_id = $1 AND status = 'active' AND step_id IS NOT NULL AND step_id <> ALL($2) RETURNING id
         )
         INSERT INTO events (enrollment_id, text)
         SELECT id, 'Paused for a person: their step was removed from the workflow' FROM paused`,
        [id, published.steps.map((s) => s.id)],
      );
    });
    res.json(await getWorkflow(id));
  });
