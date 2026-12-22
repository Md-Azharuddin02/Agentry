import type { EnrollmentStatus, Sequence } from '@agentry/shared';
import { reachable } from '@agentry/shared/workflow';
import { one, pool } from '../db/pool.js';

// What can happen to a streamer in a campaign from outside the engine: a click, a reply, a booking.

export async function addEvent(enrollmentId: number, text: string): Promise<void> {
  await pool.query('INSERT INTO events (enrollment_id, text) VALUES ($1, $2)', [enrollmentId, text]);
}

/**
 * Moves an enrollment to a status where the engine leaves it alone. Its step is kept, so it can be resumed.
 * The engine passes `onlyActive`, so it can't undo a stop or a goal that came in while it was sending.
 */
export async function setStatus(
  enrollmentId: number,
  status: EnrollmentStatus,
  text: string,
  { onlyActive = false } = {},
): Promise<void> {
  const { rowCount } = await pool.query(
    `UPDATE enrollments SET status = $2, next_run_at = NULL, error = NULL, error_detail = NULL, updated_at = now(),
       goal_at = CASE WHEN $2 = 'completed' THEN coalesce(goal_at, now()) ELSE goal_at END
     WHERE id = $1 AND (NOT $3 OR status = 'active')`,
    [enrollmentId, status, onlyActive],
  );
  if (rowCount) await addEvent(enrollmentId, text);
}

/**
 * The booking or form came in. If the workflow still has a "booking or form" step ahead, go straight to it so its
 * Yes path runs; the engine completes the streamer when that path ends. Otherwise they are done now.
 */
export async function reachGoal(enrollmentId: number, text: string): Promise<void> {
  const e = await one<{ status: EnrollmentStatus; step_id: string | null; goal_at: Date | null; sequence: Sequence }>(
    `SELECT e.status, e.step_id, e.goal_at, c.sequence FROM enrollments e JOIN campaigns c ON c.id = e.campaign_id
     WHERE e.id = $1`,
    [enrollmentId],
  );
  // Booking tools send the same booking more than once.
  if (!e || e.goal_at || e.status === 'completed') return;
  const ahead = e.status === 'active' && e.step_id ? reachable(e.sequence, e.step_id) : new Set<string>();
  const check = e.sequence.steps.find((s) => s.type === 'check_goal' && ahead.has(s.id));
  if (!check) return setStatus(enrollmentId, 'completed', text);
  await pool.query(
    'UPDATE enrollments SET goal_at = now(), step_id = $2, next_run_at = now(), attempts = 0, updated_at = now() WHERE id = $1',
    [enrollmentId, check.id],
  );
  await addEvent(enrollmentId, text);
}
