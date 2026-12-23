import type { Channel, Check, EnrollmentStatus, OnboardingSetup, Route, Sequence, Step } from '@agentry/shared';
import { fillVariables, replyEndsWait, usesVariable } from '@agentry/shared/workflow';
import { channels } from '../channels/index.js';
import { PermanentSendError, type Recipient, SendError } from '../channels/types.js';
import { env } from '../config/env.js';
import { many, one, pool } from '../db/pool.js';
import { sendCallNotices } from './calls.js';
import { emailLimitReached } from './limit.js';
import { notifyTeam } from './notify.js';
import { documentsDone, sendableLink } from './onboarding.js';
import { addEvent, setStatus } from './progress.js';

/**
 * Chasing engine (ARCHITECTURE.md §6.1): every tick claims due enrollments with
 * FOR UPDATE SKIP LOCKED and runs their current step. Lives in-process for now;
 * nothing here depends on HTTP, so it can move to its own worker later.
 */
export const TICK_MS = 15_000;
// Ten sends that all time out still finish well inside the five-minute claim.
const BATCH = 10;
const RETRY_MINUTES = [1, 5, 30];
const label: Record<Channel, string> = { discord: 'Discord message', email: 'email' };

interface Run {
  id: number;
  step_id: string;
  attempts: number;
  last_intent: Route | null;
  goal_at: Date | null;
  campaign: string;
  goal_link: string;
  sequence: Sequence;
  onboarding: OnboardingSetup | null;
  streamer: Recipient & { unsubscribed_at: string | null; unsubscribe_token: string };
}

/** Claims due enrollments and runs one step for each. Returns how many it handled. */
export async function tick(): Promise<number> {
  const claimed = await many<{ id: number }>(
    `UPDATE enrollments SET locked_until = now() + interval '5 minutes' WHERE id IN (
       SELECT e.id FROM enrollments e JOIN campaigns c ON c.id = e.campaign_id
       WHERE e.status = 'active' AND c.status = 'active' AND e.step_id IS NOT NULL AND e.next_run_at <= now()
         AND (e.locked_until IS NULL OR e.locked_until < now())
       ORDER BY e.next_run_at LIMIT ${BATCH} FOR UPDATE OF e SKIP LOCKED
     ) RETURNING id`,
  );
  for (const { id } of claimed) {
    try {
      await runStep(id);
    } catch (e) {
      console.error(`enrollment ${id} failed`, e);
      await fail(id, 'Something went wrong on our side', e instanceof Error ? e.message : String(e));
    } finally {
      await pool.query('UPDATE enrollments SET locked_until = NULL WHERE id = $1', [id]);
    }
  }
  return claimed.length;
}

/** Ends or pauses the run, unless something else already did. */
const finish = (id: number, status: EnrollmentStatus, text: string) =>
  setStatus(id, status, text, { onlyActive: true });

async function fail(id: number, error: string, detail: string | null): Promise<void> {
  await finish(id, 'failed', error);
  await pool.query('UPDATE enrollments SET error = $2, error_detail = $3 WHERE id = $1 AND status = $4', [
    id,
    error,
    detail,
    'failed',
  ]);
}

async function runStep(id: number): Promise<void> {
  const run = await one<Run>(
    `SELECT e.id, e.step_id, e.attempts, e.last_intent, e.goal_at, c.name AS campaign, c.goal_link, c.sequence, c.onboarding,
       to_jsonb(s) AS streamer
     FROM enrollments e JOIN campaigns c ON c.id = e.campaign_id JOIN streamers s ON s.id = e.streamer_id
     WHERE e.id = $1 AND e.status = 'active'`,
    [id],
  );
  if (!run) return;
  const step = run.sequence.steps.find((s) => s.id === run.step_id);
  if (!step) return finish(id, 'needs_human', 'Paused for a person: their step is no longer in the workflow');

  switch (step.type) {
    case 'message':
      return sendStep(run, step);
    case 'branch':
      return advance(run, step.routes[run.last_intent ?? 'no_reply'], { forgetReply: true });
    case 'condition': {
      const answer: Record<Check, () => unknown> = {
        has_email: () => run.streamer.email,
        has_discord: () => run.streamer.discord_id ?? run.streamer.discord_handle,
        replied: () => one("SELECT 1 FROM messages WHERE enrollment_id = $1 AND direction = 'in' LIMIT 1", [id]),
        form_submitted: () => one('SELECT 1 FROM onboardings WHERE enrollment_id = $1 AND form_at IS NOT NULL', [id]),
        call_booked: () => one('SELECT 1 FROM calls WHERE enrollment_id = $1 AND cancelled_at IS NULL', [id]),
        documents_done: () => documentsDone(id),
      };
      return advance(run, (await answer[step.check]()) ? step.yes : step.no);
    }
    case 'check_goal':
      return advance(run, run.goal_at ? step.yes : step.no);
    case 'update_status':
      if (step.status === 'completed') return finish(id, 'completed', 'Marked completed by the workflow');
      if (step.status === 'stopped') return finish(id, 'stopped', 'Stopped by the workflow');
      // Resuming carries on with the step after this one.
      await advance(run, step.next);
      return finish(id, 'needs_human', 'Waiting for a person');
    case 'stop': {
      if (run.goal_at) return finish(id, 'completed', 'Workflow finished');
      // They said yes: give them two days to finish, then a person takes over, so they don't slip through.
      const yes = await saidYes(id);
      if (yes?.recent) return hold(run, 2 * 1440, 'They said yes: waiting two days for them to finish');
      if (yes) return finish(id, 'needs_human', "They said yes, but haven't finished: follow up by hand");
      return finish(id, 'ended', 'Workflow finished');
    }
    default:
      return advance(run, step.next);
  }
}

/** Set when the last thing they told us was a yes; `recent` when our last message is about two days old at most. */
const saidYes = (id: number) =>
  one<{ recent: boolean | null }>(
    `SELECT (SELECT max(created_at) FROM messages WHERE enrollment_id = $1 AND direction = 'out' AND status = 'sent')
         > now() - interval '47 hours' AS recent
     FROM (SELECT intent FROM messages WHERE enrollment_id = $1 AND direction = 'in'
             AND intent NOT IN ('out_of_office', 'other') ORDER BY created_at DESC, id DESC LIMIT 1) last
     WHERE intent = 'interested'`,
    [id],
  );

/**
 * Cal.com hands `metadata` back with the booking. That tells us who booked when we only know them on Discord,
 * or when they book with another email address.
 */
export function personalLink(link: string, token: string): string {
  if (!URL.canParse(link)) return link;
  const url = new URL(link);
  if (!/(^|\.)cal\.(com|eu)$/.test(url.hostname)) return link;
  url.searchParams.set('metadata[agentry]', token);
  return url.href;
}

/** Moves on, unless a click, reply or booking changed the enrollment while this step ran. */
async function advance(run: Run, target: string | undefined, { forgetReply = false } = {}): Promise<void> {
  const next = run.sequence.steps.find((s) => s.id === target);
  if (!next) return finish(run.id, 'needs_human', 'Paused for a person: the workflow has no next step here');
  await pool.query(
    `UPDATE enrollments e SET step_id = $3, attempts = 0, updated_at = now(),
       last_intent = CASE WHEN $5 THEN NULL ELSE last_intent END,
       -- A reply that came in after the last message ends the wait before it starts.
       next_run_at = CASE WHEN $6 AND last_intent IS NOT NULL AND NOT $5 AND (
           SELECT direction = 'in' FROM messages WHERE enrollment_id = e.id AND status = 'sent' ORDER BY created_at DESC LIMIT 1
         ) THEN now() ELSE now() + make_interval(secs => $4) END
     WHERE id = $1 AND status = 'active' AND step_id = $2`,
    [
      run.id,
      run.step_id,
      next.id,
      next.type === 'wait' ? next.days * 86_400 : 0,
      forgetReply,
      next.type === 'wait' && replyEndsWait(run.sequence, next),
    ],
  );
}

/** Try the same step again later without counting it as a failed attempt. */
async function hold(run: Run, minutes: number, reason: string): Promise<void> {
  await pool.query(
    'UPDATE enrollments SET next_run_at = now() + make_interval(mins => $2) WHERE id = $1 AND step_id = $3',
    [run.id, minutes, run.step_id],
  );
  // Said once, not on every try.
  await pool.query(
    `INSERT INTO events (enrollment_id, text) SELECT $1, $2::text WHERE $2::text IS DISTINCT FROM
       (SELECT text FROM events WHERE enrollment_id = $1 ORDER BY id DESC LIMIT 1)`,
    [run.id, reason],
  );
}

async function sendStep(run: Run, step: Step & { type: 'message' }): Promise<void> {
  const { streamer } = run;
  const skip = async (reason: string) => {
    await addEvent(run.id, `Skipped the ${label[step.channel]}: ${reason}`);
    await advance(run, step.next);
  };
  if (step.channel === 'email' && streamer.unsubscribed_at) return skip('they unsubscribed');

  const adapter = channels[step.channel];
  if (!adapter?.status.connected)
    return hold(run, 5, `Waiting: ${step.channel === 'email' ? 'email' : 'Discord'} isn't connected`);
  if (step.channel === 'email' && (await emailLimitReached()))
    return hold(run, 60, 'Waiting: the daily email limit has been reached');

  let onboardingLink = '';
  if (usesVariable(step, 'onboarding_link')) {
    if (!run.onboarding?.enabled)
      return finish(run.id, 'needs_human', 'Paused for a person: onboarding is turned off for this campaign');
    const link = await sendableLink(run.id);
    if (!link) return finish(run.id, 'needs_human', 'Paused for a person: their onboarding link is turned off');
    onboardingLink = link;
  }
  const values = {
    onboarding_link: onboardingLink,
    first_name: streamer.name.split(/\s+/)[0] ?? streamer.name,
    name: streamer.name,
    goal_link: personalLink(run.goal_link, streamer.unsubscribe_token),
    campaign: run.campaign,
  };
  const subject = step.channel === 'email' ? fillVariables(step.subject ?? '', values) : null;
  const body = fillVariables(step.body, values);
  // The unique index allows one row per step, and a sent one is never reused: a retry can't send twice.
  const reserved = await one<{ id: number }>(
    `INSERT INTO messages (enrollment_id, streamer_id, channel, direction, status, step_id, subject, body)
     VALUES ($1, $2, $3, 'out', 'pending', $4, $5, $6)
     ON CONFLICT (enrollment_id, step_id) WHERE direction = 'out' AND step_id IS NOT NULL
     DO UPDATE SET status = 'pending', channel = excluded.channel, subject = excluded.subject, body = excluded.body
       WHERE messages.status <> 'sent'
     RETURNING id`,
    [run.id, streamer.id, step.channel, step.id, subject, body],
  );
  if (!reserved) return advance(run, step.next);

  let externalId: string;
  try {
    const before = await one<{ external_id: string }>(
      `SELECT external_id FROM messages WHERE enrollment_id = $1 AND channel = $2 AND external_id IS NOT NULL
       ORDER BY created_at DESC LIMIT 1`,
      [run.id, step.channel],
    );
    externalId = await adapter.send(streamer, {
      subject: subject ?? undefined,
      body,
      inReplyTo: before?.external_id,
      unsubscribeUrl: new URL(`/hooks/unsubscribe/${streamer.unsubscribe_token}`, env.PUBLIC_URL).href,
    });
  } catch (e) {
    const permanent = e instanceof PermanentSendError;
    const retry = permanent ? undefined : RETRY_MINUTES[run.attempts];
    if (retry) {
      await pool.query(
        `UPDATE enrollments SET attempts = attempts + 1, next_run_at = now() + make_interval(mins => $2)
         WHERE id = $1 AND step_id = $3`,
        [run.id, retry, run.step_id],
      );
      return;
    }
    await pool.query("UPDATE messages SET status = 'failed', created_at = now() WHERE id = $1", [reserved.id]);
    const reason = e instanceof SendError ? e.message : 'the message could not be sent';
    if (permanent) return skip(reason);
    // Resuming starts with fresh attempts.
    await pool.query('UPDATE enrollments SET attempts = 0 WHERE id = $1', [run.id]);
    return fail(
      run.id,
      `Couldn't send the ${label[step.channel]}: ${reason}`,
      (e instanceof SendError && e.detail) || (e instanceof Error ? e.message : String(e)),
    );
  }
  await pool.query("UPDATE messages SET status = 'sent', external_id = $2, created_at = now() WHERE id = $1", [
    reserved.id,
    externalId,
  ]);
  await advance(run, step.next);
}

export function startEngine(): { stop(): Promise<void> } {
  let stopping = false;
  let current: Promise<void> | undefined;
  const loop = async () => {
    try {
      while (!stopping && (await tick()) > 0);
      if (!stopping) await sendCallNotices();
      if (!stopping) await notifyTeam();
    } catch (e) {
      console.error('engine tick failed', e);
    }
  };
  const run = () => {
    current ??= loop().finally(() => {
      current = undefined;
    });
  };
  const timer = setInterval(run, TICK_MS);
  run();
  return {
    /** Resolves once the batch in hand is finished, so nothing is cut off mid-send. */
    stop: async () => {
      stopping = true;
      clearInterval(timer);
      await current;
    },
  };
}
