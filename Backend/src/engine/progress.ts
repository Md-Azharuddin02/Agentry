import type { Check, EnrollmentStatus, Sequence } from '@agentry/shared';
import { reachable } from '@agentry/shared/workflow';
import { one, pool } from '../db/pool.js';

// What can happen to a streamer in a campaign from outside the engine: a click, a reply, a booking.

export async function addEvent(enrollmentId: number, text: string): Promise<void> {
  await pool.query('INSERT INTO events (enrollment_id, text) VALUES ($1, $2)', [enrollmentId, text]);
}

/**
 * Moves an enrollment to a status where the engine leaves it alone. Its step is kept, so it can be resumed.
 * The engine passes `onlyActive`, so it can't undo a stop or a goal that came in while it was sending.
 * `once` does nothing for someone who is there already, however many ask at the same moment.
 */
export async function setStatus(
  enrollmentId: number,
  status: EnrollmentStatus,
  text: string,
  { onlyActive = false, once = false } = {},
): Promise<void> {
  const { rowCount } = await pool.query(
    `UPDATE enrollments SET status = $2, next_run_at = NULL, error = NULL, error_detail = NULL, updated_at = now(),
       goal_at = CASE WHEN $2 = 'completed' THEN coalesce(goal_at, now()) ELSE goal_at END
     WHERE id = $1 AND (NOT $3 OR status = 'active') AND (NOT $4 OR status <> $2)`,
    [enrollmentId, status, onlyActive, once],
  );
  if (rowCount) await addEvent(enrollmentId, text);
}

interface Position {
  status: EnrollmentStatus;
  step_id: string | null;
  goal_at: Date | null;
  sequence: Sequence;
}
const position = (enrollmentId: number) =>
  one<Position>(
    `SELECT e.status, e.step_id, e.goal_at, c.sequence FROM enrollments e JOIN campaigns c ON c.id = e.campaign_id
     WHERE e.id = $1`,
    [enrollmentId],
  );
/** The steps they can still come to, the current one included. */
function ahead({ status, step_id, sequence }: Position) {
  const ids = status === 'active' && step_id ? reachable(sequence, step_id) : new Set<string>();
  return sequence.steps.filter((s) => ids.has(s.id));
}

/** A condition has just become true, with more still to do: go to the step that asks, skipping reminders before it. */
export async function answerCheck(enrollmentId: number, answered: Check): Promise<void> {
  const e = await position(enrollmentId);
  const check = e && ahead(e).find((s) => s.type === 'condition' && s.check === answered);
  if (!check) return;
  // Only from the step we looked at: the engine may have moved them on meanwhile.
  await pool.query(
    `UPDATE enrollments SET step_id = $2, next_run_at = now(), attempts = 0, updated_at = now()
     WHERE id = $1 AND status = 'active' AND step_id = $3`,
    [enrollmentId, check.id, e.step_id],
  );
}

/**
 * The booking or form came in. If the workflow still has a "booking or form" step ahead, go straight to it so its
 * Yes path runs; the engine completes the streamer when that path ends. Otherwise they are done now.
 * `answered` is a condition that has just become true, which counts as such a step too.
 */
export async function reachGoal(enrollmentId: number, text: string, answered?: Check): Promise<void> {
  const e = await position(enrollmentId);
  // Booking tools send the same booking more than once.
  if (!e || e.goal_at || e.status === 'completed') return;
  const check = ahead(e).find((s) => s.type === 'check_goal' || (s.type === 'condition' && s.check === answered));
  if (!check) return setStatus(enrollmentId, 'completed', text, { once: true });
  // Only the first of several can find goal_at empty.
  const { rowCount } = await pool.query(
    `UPDATE enrollments SET goal_at = now(), step_id = $2, next_run_at = now(), attempts = 0, updated_at = now()
     WHERE id = $1 AND goal_at IS NULL`,
    [enrollmentId, check.id],
  );
  if (rowCount) await addEvent(enrollmentId, text);
}
