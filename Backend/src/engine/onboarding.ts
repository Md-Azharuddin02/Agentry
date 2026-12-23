import { randomBytes } from 'node:crypto';
import type { Check } from '@agentry/shared';
import { env } from '../config/env.js';
import { many, one } from '../db/pool.js';
import { answerCheck, reachGoal } from './progress.js';

export const newToken = () => randomBytes(24).toString('base64url');
/** How long a link works after it was last sent or copied anew. */
export const LINK_LIFE = "interval '30 days'";
export const linkFor = (token: string) => new URL(`/welcome/${token}`, env.PUBLIC_URL).href;

/** For a message about to go out: makes the link or gives it a fresh 30 days. Undefined when a teammate turned it off. */
export async function sendableLink(enrollmentId: number): Promise<string | undefined> {
  const row = await one<{ token: string }>(
    `INSERT INTO onboardings (enrollment_id, token, expires_at) VALUES ($1, $2, now() + ${LINK_LIFE})
     ON CONFLICT (enrollment_id) DO UPDATE SET expires_at = excluded.expires_at WHERE onboardings.token IS NOT NULL
     RETURNING token`,
    [enrollmentId, newToken()],
  );
  return row && linkFor(row.token);
}

/** For queries joining campaigns c and enrollments e: their onboarding o, current call k and signature sg, when there are any. */
export const JOIN_ONBOARDING = `LEFT JOIN onboardings o ON o.enrollment_id = e.id
  LEFT JOIN calls k ON k.enrollment_id = e.id AND k.cancelled_at IS NULL
  LEFT JOIN signatures sg ON sg.enrollment_id = e.id`;
export const HAS_ONBOARDING =
  "(coalesce((c.onboarding->>'enabled')::boolean, false) OR o.form_at IS NOT NULL OR k.id IS NOT NULL OR sg.name IS NOT NULL OR EXISTS (SELECT 1 FROM documents WHERE enrollment_id = e.id))";
/** Sent, or nothing to fill in. */
export const FORM_DONE = "(o.form_at IS NOT NULL OR jsonb_array_length(c.onboarding->'fields') = 0)";
const NO_CALL = "c.onboarding->'call' IS NULL";
/** Every required document is in and the agreement is signed, as far as the campaign asks for them. */
const DOCUMENTS_DONE = `((sg.name IS NOT NULL OR c.onboarding->'agreement' IS NULL) AND NOT EXISTS (
  SELECT 1 FROM jsonb_array_elements(coalesce(c.onboarding->'documents', '[]')) d WHERE (d->>'required')::boolean
    AND NOT EXISTS (SELECT 1 FROM documents f WHERE f.enrollment_id = e.id AND f.field = d->>'id')))`;
const ALL_DONE = `${FORM_DONE} AND (k.id IS NOT NULL OR ${NO_CALL}) AND ${DOCUMENTS_DONE}`;
const FROM_ENROLLMENT = `FROM enrollments e JOIN campaigns c ON c.id = e.campaign_id ${JOIN_ONBOARDING} WHERE e.id = $1`;
// The workflow moves on once a call is booked; onboarding itself is complete when the call is over.
export const STATUS = `CASE
  WHEN o.enrollment_id IS NOT NULL AND ${FORM_DONE} AND (k.ends_at < now() OR (k.id IS NULL AND ${NO_CALL}))
    THEN CASE WHEN ${DOCUMENTS_DONE} THEN 'completed' ELSE 'documents_pending' END
  WHEN k.id IS NOT NULL THEN 'call_booked'
  WHEN o.form_at IS NOT NULL THEN 'form_submitted'
  WHEN o.enrollment_id IS NULL THEN 'not_invited' ELSE 'pending' END`;

/** Only true when the campaign asks for documents or a signature. */
export async function documentsDone(enrollmentId: number): Promise<boolean> {
  const row = await one<{ done: boolean }>(
    `SELECT ${DOCUMENTS_DONE} AND (c.onboarding->'agreement' IS NOT NULL
       OR jsonb_array_length(coalesce(c.onboarding->'documents', '[]')) > 0) AS done ${FROM_ENROLLMENT}`,
    [enrollmentId],
  );
  return Boolean(row?.done);
}

/** A streamer finished one part. The last part reaches the campaign's goal. Doing it twice changes nothing. */
export async function finishPart(
  enrollmentId: number,
  part: Extract<Check, 'form_submitted' | 'call_booked' | 'documents_done'>,
): Promise<void> {
  const all = await one<{ done: boolean }>(`SELECT ${ALL_DONE} AS done ${FROM_ENROLLMENT}`, [enrollmentId]);
  if (all?.done) await reachGoal(enrollmentId, 'Goal reached: onboarding completed', part);
  else await answerCheck(enrollmentId, part);
}

/** After the team asks for less: whoever had only that left to do has now finished. */
export async function finishThoseDone(campaignId: number): Promise<void> {
  const rows = await many<{ id: number }>(
    `SELECT e.id FROM enrollments e JOIN campaigns c ON c.id = e.campaign_id ${JOIN_ONBOARDING}
     WHERE c.id = $1 AND (c.onboarding->>'enabled')::boolean AND o.enrollment_id IS NOT NULL
       AND e.goal_at IS NULL AND e.status NOT IN ('stopped', 'completed') AND ${ALL_DONE}`,
    [campaignId],
  );
  for (const { id } of rows) await reachGoal(id, 'Goal reached: onboarding completed');
}
