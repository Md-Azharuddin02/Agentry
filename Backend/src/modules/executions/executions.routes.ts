import type {
  Dashboard,
  DayActivity,
  ExecutionDetail,
  ExecutionEntry,
  ExecutionRow,
  FailedExecution,
} from '@agentry/shared';
import { Router } from 'express';
import { many, one } from '../../db/pool.js';
import { idParam, missing } from '../../http/errors.js';
import { userOf } from '../../http/requireUser.js';

const PEOPLE = `json_build_object('id', s.id, 'name', s.name) AS streamer, json_build_object('id', c.id, 'name', c.name) AS campaign`;
const JOINS = `JOIN streamers s ON s.id = e.streamer_id JOIN campaigns c ON c.id = e.campaign_id`;
const KIND = `CASE WHEN m.direction = 'in' THEN 'reply' ELSE m.status END`;
const UNKNOWN = "'Unknown error'";

/** The last $1 days up to and including today, in the organization's time zone. */
const SPAN = `span AS (
  SELECT timezone, today, (today - ($1::int - 1))::timestamp AT TIME ZONE timezone AS since
  FROM (SELECT timezone, (now() AT TIME ZONE timezone)::date AS today FROM organization) o)`;

/** Limits to campaigns owned by the user in `param`, or to nothing when it is null. */
const ownedBy = (param: string, enrollmentId: string) =>
  `(${param}::int IS NULL OR ${enrollmentId} IN (
    SELECT e.id FROM enrollments e JOIN campaigns c ON c.id = e.campaign_id WHERE c.owner_id = ${param}))`;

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
  .get('/dashboard', async (req, res) => {
    const days = [7, 14, 30].find((n) => n === Number(req.query.days)) ?? 7;
    const owner = req.query.mine ? userOf(res).id : null;
    const [totals, funnel, daily, failures] = await Promise.all([
      one<Pick<Dashboard, 'active_campaigns' | 'pending' | 'started'>>(
        `WITH started AS (
           SELECT e.status, EXISTS (SELECT 1 FROM messages WHERE enrollment_id = e.id AND direction = 'in') AS replied
           FROM enrollments e
           WHERE EXISTS (SELECT 1 FROM messages WHERE enrollment_id = e.id AND direction = 'out' AND status = 'sent')
             AND ${ownedBy('$1', 'e.id')})
         SELECT (SELECT count(*)::int FROM campaigns
             WHERE status = 'active' AND ($1::int IS NULL OR owner_id = $1)) AS active_campaigns,
           (SELECT count(*)::int FROM started WHERE status = 'active' AND NOT replied) AS pending,
           (SELECT count(*)::int FROM started) AS started`,
        [owner],
      ),
      one<Dashboard['funnel']>(
        `WITH ${SPAN}, reached AS (
           SELECT DISTINCT streamer_id AS id FROM messages, span
           WHERE direction = 'out' AND status = 'sent' AND created_at >= since AND ${ownedBy('$2', 'enrollment_id')})
         SELECT count(*)::int AS contacted,
           count(*) FILTER (WHERE EXISTS (SELECT 1 FROM messages
             WHERE streamer_id = reached.id AND direction = 'in' AND created_at >= since
               AND ${ownedBy('$2', 'enrollment_id')}))::int AS replied,
           count(*) FILTER (WHERE EXISTS (SELECT 1 FROM enrollments
             WHERE streamer_id = reached.id AND status = 'completed' AND goal_at >= since
               AND ${ownedBy('$2', 'enrollments.id')}))::int AS converted
         FROM reached, span`,
        [days, owner],
      ),
      many<DayActivity>(
        `WITH ${SPAN}, happened AS (
           SELECT created_at AS at, CASE direction WHEN 'in' THEN 'reply' ELSE 'sent' END AS kind
           FROM messages, span WHERE created_at >= since AND (direction = 'in' OR status = 'sent')
             AND ${ownedBy('$2', 'enrollment_id')}
           UNION ALL
           SELECT goal_at, 'goal' FROM enrollments, span WHERE goal_at >= since AND status = 'completed'
             AND ${ownedBy('$2', 'enrollments.id')})
         SELECT to_char(day, 'YYYY-MM-DD') AS day,
           count(*) FILTER (WHERE kind = 'sent')::int AS sent,
           count(*) FILTER (WHERE kind = 'reply')::int AS replies,
           count(*) FILTER (WHERE kind = 'goal')::int AS conversions
         FROM span CROSS JOIN LATERAL (SELECT today - ago AS day FROM generate_series(0, $1::int - 1) ago) d
         LEFT JOIN happened ON (at AT TIME ZONE timezone)::date = day
         GROUP BY day ORDER BY day`,
        [days, owner],
      ),
      many<FailedExecution>(
        `SELECT e.id AS enrollment_id, ${PEOPLE}, coalesce(e.error, ${UNKNOWN}) AS error, e.updated_at AS failed_at
         FROM enrollments e ${JOINS} WHERE e.status = 'failed' AND ($1::int IS NULL OR c.owner_id = $1)
         ORDER BY e.updated_at DESC`,
        [owner],
      ),
    ]);
    if (!totals || !funnel) throw new Error('dashboard counts returned no row');
    res.json({ ...totals, funnel, daily, failures } satisfies Dashboard);
  });
