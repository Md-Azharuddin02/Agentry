import type {
  Activity,
  Dashboard,
  ExecutionDetail,
  ExecutionEntry,
  ExecutionRow,
  FailedExecution,
} from '@agentry/shared';
import { Router } from 'express';
import { many, one } from '../../db/pool.js';
import { idParam, missing } from '../../http/errors.js';

const PEOPLE = `json_build_object('id', s.id, 'name', s.name) AS streamer, json_build_object('id', c.id, 'name', c.name) AS campaign`;
const JOINS = `JOIN streamers s ON s.id = e.streamer_id JOIN campaigns c ON c.id = e.campaign_id`;
const KIND = `CASE WHEN m.direction = 'in' THEN 'reply' ELSE m.status END`;
const UNKNOWN = "'Unknown error'";

const EXECUTION = `
  SELECT e.id AS enrollment_id, e.status, ${PEOPLE}, last.channel, e.next_run_at, e.updated_at,
    (SELECT step FROM jsonb_array_elements(c.sequence->'steps') step WHERE step->>'id' = e.step_id LIMIT 1) AS step,
    CASE WHEN e.status = 'failed' THEN coalesce(e.error, ${UNKNOWN}) END AS error
  FROM enrollments e ${JOINS}
  LEFT JOIN LATERAL (
    SELECT channel FROM messages WHERE enrollment_id = e.id AND status <> 'pending' ORDER BY created_at DESC LIMIT 1
  ) last ON true`;

export const executionsRoutes = Router()
  .get('/executions', async (_req, res) => {
    res.json(
      await many<ExecutionRow>(
        `${EXECUTION} WHERE e.step_id IS NOT NULL OR last.channel IS NOT NULL ORDER BY e.updated_at DESC, e.id DESC`,
      ),
    );
  })
  .get('/executions/:id', async (req, res) => {
    const id = idParam(req, 'Execution');
    const [row, detail, history] = await Promise.all([
      one<ExecutionRow>(`${EXECUTION} WHERE e.id = $1`, [id]),
      one<{ error_detail: string | null }>(
        "SELECT CASE WHEN status = 'failed' THEN error_detail END AS error_detail FROM enrollments WHERE id = $1",
        [id],
      ),
      many<ExecutionEntry>(
        `SELECT 'm' || m.id AS id, ${KIND} AS kind, m.channel, m.created_at,
           CASE ${KIND} WHEN 'reply' THEN 'Replied: ' || coalesce(m.summary, m.body)
             WHEN 'failed' THEN 'Couldn''t send: ' || m.body ELSE 'Sent: ' || m.body END AS text
         FROM messages m WHERE m.enrollment_id = $1 AND m.status <> 'pending'
         UNION ALL
         SELECT 'e' || id, 'event', NULL, created_at, text FROM events WHERE enrollment_id = $1
         ORDER BY created_at`,
        [id],
      ),
    ]);
    if (!row) throw missing('Execution');
    res.json({ ...row, error_detail: detail?.error_detail ?? null, history } satisfies ExecutionDetail);
  })
  .get('/dashboard', async (_req, res) => {
    const [counts, activity, failures] = await Promise.all([
      one<Omit<Dashboard, 'activity' | 'failures'>>(
        `SELECT
           (SELECT count(*)::int FROM campaigns WHERE status = 'active') AS active_campaigns,
           (SELECT count(DISTINCT streamer_id)::int FROM messages WHERE direction = 'out' AND status = 'sent') AS contacted,
           (SELECT count(*)::int FROM enrollments e WHERE status = 'active'
              AND EXISTS (SELECT 1 FROM messages WHERE enrollment_id = e.id AND direction = 'out' AND status = 'sent')
              AND NOT EXISTS (SELECT 1 FROM messages WHERE enrollment_id = e.id AND direction = 'in')) AS pending,
           (SELECT count(*)::int FROM enrollments WHERE status = 'completed') AS conversions`,
      ),
      many<Activity>(
        `SELECT a.id, a.kind, a.text, a.created_at, ${PEOPLE} FROM (
           (SELECT 'm' || m.id AS id, ${KIND} AS kind, m.enrollment_id, m.created_at,
              CASE ${KIND} WHEN 'reply' THEN 'Replied: ' || coalesce(m.summary, m.body)
                WHEN 'failed' THEN 'Couldn''t send ' ELSE 'Sent ' END ||
              CASE WHEN m.direction = 'in' THEN '' WHEN m.channel = 'discord' THEN 'Discord message' ELSE 'email' END AS text
            FROM messages m WHERE m.enrollment_id IS NOT NULL AND m.status <> 'pending' ORDER BY m.created_at DESC LIMIT 12)
           UNION ALL
           (SELECT 'e' || id, 'event', enrollment_id, created_at, text FROM events ORDER BY created_at DESC LIMIT 12)
         ) a JOIN enrollments e ON e.id = a.enrollment_id ${JOINS} ORDER BY a.created_at DESC LIMIT 12`,
      ),
      many<FailedExecution>(
        `SELECT e.id AS enrollment_id, ${PEOPLE}, coalesce(e.error, ${UNKNOWN}) AS error, e.updated_at AS failed_at
         FROM enrollments e ${JOINS} WHERE e.status = 'failed' ORDER BY e.updated_at DESC`,
      ),
    ]);
    if (!counts) throw new Error('dashboard counts returned no row');
    res.json({ ...counts, activity, failures } satisfies Dashboard);
  });
