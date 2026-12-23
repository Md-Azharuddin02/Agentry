import type { Channel } from '@agentry/shared';
import type pg from 'pg';
import { type Booking, getBooking } from '../calendly/client.js';
import { sendTeamEmail } from '../channels/email.js';
import { channels } from '../channels/index.js';
import { checkRecipient } from '../channels/recipients.js';
import type { TeamMail } from '../channels/template.js';
import { PermanentSendError, type Recipient } from '../channels/types.js';
import { env, features } from '../config/env.js';
import { many, one, pool, transaction } from '../db/pool.js';
import { emailLimitReached } from './limit.js';
import { finishPart } from './onboarding.js';
import { addEvent } from './progress.js';

// Calls booked in Calendly: keeping up with them, and telling both sides.

type Kind = 'booked' | 'moved' | 'cancelled' | 'reminder_day' | 'reminder_hour';

/** "Tuesday 29 December 2026 at 15:00 (Europe/London)" */
export function callTime(date: Date, timezone: string): string {
  const write = (timeZone: string) =>
    `${new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeStyle: 'short', timeZone }).format(date)} (${timeZone})`;
  try {
    return write(timezone);
  } catch {
    return write('UTC');
  }
}

/**
 * Brings our copy of a booking up to date with Calendly. Webhooks, the streamer's page and reminders all end up here,
 * so it doesn't matter which comes first or how often: we ask Calendly how things stand and act on what changed.
 * False when the booking isn't from an onboarding page, or not from this streamer's.
 */
export async function syncCall(uri: string, onlyFor?: number): Promise<boolean> {
  const booking = await getBooking(uri);
  const row = await one<{ id: number }>(
    `SELECT enrollment_id AS id FROM onboardings WHERE call_ref::text = $1
     UNION ALL SELECT enrollment_id FROM calls WHERE invitee = ANY($2) LIMIT 1`,
    [booking.tracking?.utm_content ?? '', [uri, booking.uri, booking.old_invitee]],
  );
  if (!row || (onlyFor && row.id !== onlyFor)) return false;
  const booked = await transaction((db) => record(db, row.id, booking));
  // Also when nothing changed: the first try may have been cut off right here.
  if (booked) await finishPart(row.id, 'call_booked');
  return true;
}

/** Returns whether this booking is now their call. */
async function record(db: pg.PoolClient, id: number, booking: Booking): Promise<boolean> {
  // One at a time for each streamer.
  await db.query('SELECT 1 FROM enrollments WHERE id = $1 FOR UPDATE', [id]);
  const {
    rows: [current],
  } = await db.query<{
    id: number;
    invitee: string;
    starts_at: Date;
    ends_at: Date;
    booked_at: Date;
    timezone: string;
  }>('SELECT * FROM calls WHERE enrollment_id = $1 AND cancelled_at IS NULL', [id]);
  const { details } = booking;
  const start = new Date(details.start_time);
  const event = (text: string) => db.query('INSERT INTO events (enrollment_id, text) VALUES ($1, $2)', [id, text]);
  const place = details.location?.join_url ?? details.location?.location ?? null;
  const drop = async (callId: number) => {
    await db.query('UPDATE calls SET cancelled_at = now() WHERE id = $1', [callId]);
    await db.query('DELETE FROM call_notices WHERE call_id = $1 AND done_at IS NULL', [callId]);
  };

  if (booking.status === 'canceled' || details.status === 'canceled') {
    // Another call has taken its place, or it is over.
    if (current?.invitee !== booking.uri || current.ends_at < new Date()) return false;
    await drop(current.id);
    await db.query(
      "INSERT INTO call_notices (call_id, kind, audience, due_at) VALUES ($1, 'cancelled', 'team', now())",
      [current.id],
    );
    await event(`Call cancelled: it was on ${callTime(current.starts_at, current.timezone)}`);
    // The goal is undone. A person decides what next, unless the team had already stopped.
    await db.query(
      `UPDATE enrollments SET status = 'needs_human', goal_at = NULL, next_run_at = NULL, updated_at = now()
       WHERE id = $1 AND status <> 'stopped'`,
      [id],
    );
    return false;
  }

  if (current?.invitee === booking.uri) {
    await db.query('UPDATE calls SET place = coalesce($2, place) WHERE id = $1', [current.id, place]);
    return true;
  }
  // Old news arriving late.
  if (current && current.booked_at > new Date(booking.created_at)) return false;
  if (current) await drop(current.id);
  const timezone = booking.timezone ?? 'UTC';
  const {
    rows: [call],
  } = await db.query<{ id: number }>(
    `INSERT INTO calls (enrollment_id, invitee, starts_at, ends_at, place, email, timezone, reschedule_url, cancel_url, booked_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT (invitee) DO NOTHING RETURNING id`,
    [
      id,
      booking.uri,
      start,
      details.end_time,
      place,
      booking.email,
      timezone,
      booking.reschedule_url,
      booking.cancel_url,
      booking.created_at,
    ],
  );
  if (!call) return false;
  const moved = Boolean(booking.old_invitee);
  await event(`Call ${moved ? 'moved to' : 'booked for'} ${callTime(start, timezone)}`);
  if (current && !moved)
    await event(`They booked twice. Cancel the call on ${callTime(current.starts_at, timezone)} in Calendly`);
  // No reminder that would arrive right after the confirmation.
  await db.query(
    `INSERT INTO call_notices (call_id, kind, audience, due_at)
     SELECT $1, kind, audience, due_at FROM (VALUES ('streamer'), ('team')) a (audience), (VALUES
         ($3, now()),
         ('reminder_day', $2::timestamptz - interval '1 day'),
         ('reminder_hour', $2::timestamptz - interval '1 hour')
       ) k (kind, due_at)
     WHERE kind = $3 OR due_at > now() + interval '1 hour'`,
    [call.id, start, moved ? 'moved' : 'booked'],
  );
  return true;
}

interface Notice {
  id: number;
  kind: Kind;
  audience: 'streamer' | 'team';
  call_id: number;
  invitee: string;
  starts_at: Date;
  place: string | null;
  email: string;
  timezone: string;
  reschedule_url: string;
  enrollment_id: number;
  owner_id: number | null;
  campaign: string;
  organization: string;
  organization_timezone: string;
  streamer: Recipient & { unsubscribed_at: string | null; unsubscribe_token: string };
  /** Where we last wrote to or heard from them. */
  last_channel: Channel | null;
}
type SendTeam = (to: string, mail: TeamMail) => Promise<void>;

/** Sends the confirmations and reminders that are due. One that can't go out yet is tried again until the call starts. */
export async function sendCallNotices(
  sendTeam: SendTeam | undefined = features.emailOut ? sendTeamEmail : undefined,
): Promise<void> {
  // Moving the time is the claim: nobody else picks it up, and it comes round again if this server stops.
  const claimed = await many<{ id: number }>(
    `UPDATE call_notices SET due_at = now() + interval '5 minutes' WHERE id IN (
       SELECT id FROM call_notices WHERE done_at IS NULL AND due_at <= now() ORDER BY due_at LIMIT 10 FOR UPDATE SKIP LOCKED
     ) RETURNING id`,
  );
  for (const { id } of claimed) {
    try {
      if (await sendNotice(id, sendTeam))
        await pool.query('UPDATE call_notices SET done_at = now() WHERE id = $1', [id]);
    } catch (e) {
      console.error(`call notice ${id} failed`, e);
    }
  }
}

const load = (id: number) =>
  one<Notice>(
    `SELECT n.id, n.kind, n.audience, n.call_id, k.invitee, k.starts_at, k.place, k.email, k.timezone, k.reschedule_url,
       k.enrollment_id, c.name AS campaign, g.name AS organization, g.timezone AS organization_timezone,
       (SELECT id FROM users WHERE id = c.owner_id AND removed_at IS NULL) AS owner_id, to_jsonb(s) AS streamer,
       (SELECT channel FROM messages WHERE enrollment_id = e.id AND status = 'sent' ORDER BY created_at DESC LIMIT 1) AS last_channel
     FROM call_notices n JOIN calls k ON k.id = n.call_id JOIN enrollments e ON e.id = k.enrollment_id
       JOIN campaigns c ON c.id = e.campaign_id JOIN streamers s ON s.id = e.streamer_id CROSS JOIN organization g
     WHERE n.id = $1`,
    [id],
  );

/** Whether it is dealt with: sent, or no longer any use. */
async function sendNotice(id: number, sendTeam?: SendTeam): Promise<boolean> {
  let notice = await load(id);
  if (!notice) return true;
  if (notice.starts_at < new Date()) return true;
  if (notice.kind.startsWith('reminder')) {
    // The call may have moved without us hearing. If Calendly is down, a reminder is still better than none.
    await syncCall(notice.invitee).catch((e) => console.error('checking a call before its reminder failed', e));
    notice = await load(id);
    if (!notice) return true;
  }
  return notice.audience === 'team' ? tellTeam(notice, sendTeam) : tellStreamer(notice);
}

async function tellStreamer(n: Notice): Promise<boolean> {
  const confirmation = !n.kind.startsWith('reminder');
  const email = !n.streamer.unsubscribed_at && !confirmation;
  const to = { ...n.streamer, email: n.streamer.email ?? n.email };
  const usable: Channel[] = [];
  if (n.streamer.discord_id ?? n.streamer.discord_handle) usable.push('discord');
  // Calendly always emails a confirmation itself, and nobody needs two.
  if (email) usable.push('email');
  // The one they last used goes first.
  usable.sort((a, b) => Number(b === n.last_channel) - Number(a === n.last_channel));

  const when = callTime(n.starts_at, n.timezone);
  const about = `your call with ${n.organization}`;
  const opening = {
    booked: `Y${about.slice(1)} is booked for ${when}.`,
    moved: `Y${about.slice(1)} has moved to ${when}.`,
  }[n.kind as string];
  const body = [
    `Hi ${n.streamer.name.split(/\s+/)[0]},`,
    opening ?? `A reminder of ${about} on ${when}.`,
    n.place && `${/^https?:/.test(n.place) ? 'Join here' : 'Where'}: ${n.place}`,
    `Need another time? ${n.reschedule_url}`,
  ]
    .filter(Boolean)
    .join('\n\n');
  const subject = `Reminder: ${about}`;

  let problem = '';
  for (const channel of usable) {
    const adapter = channels[channel];
    if (!adapter) continue;
    // Not now, but soon: come back to it.
    if (!adapter.status.connected || (channel === 'email' && (await emailLimitReached()))) return false;
    try {
      const externalId = await adapter.send(to, {
        subject: channel === 'email' ? subject : undefined,
        body,
        unsubscribeUrl: new URL(`/hooks/unsubscribe/${n.streamer.unsubscribe_token}`, env.PUBLIC_URL).href,
      });
      await pool.query(
        `INSERT INTO messages (enrollment_id, streamer_id, channel, direction, status, subject, body, external_id)
         VALUES ($1, $2, $3, 'out', 'sent', $4, $5, $6)`,
        [n.enrollment_id, n.streamer.id, channel, channel === 'email' ? subject : null, body, externalId],
      );
      return true;
    } catch (e) {
      if (!(e instanceof PermanentSendError)) throw e;
      problem = e.message;
    }
  }
  if (!confirmation)
    await addEvent(n.enrollment_id, `Couldn't remind them of the call: ${problem || 'no way to reach them'}`);
  return true;
}

async function tellTeam(n: Notice, send?: SendTeam): Promise<boolean> {
  if (!send) return true;
  if (!channels.email?.status.connected) return false;
  // The campaign's owner, or everyone when it has none.
  const team = await many<{ name: string; email: string }>(
    `SELECT name, email FROM users
     WHERE removed_at IS NULL AND (notifications->>'calls')::boolean AND ($1::int IS NULL OR id = $1)`,
    [n.owner_id],
  );
  const when = callTime(n.starts_at, n.organization_timezone);
  const { name } = n.streamer;
  const subject = {
    booked: `${name} booked a call`,
    moved: `${name} moved their call`,
    cancelled: `The call with ${name} was cancelled`,
    reminder_day: `Coming up: your call with ${name}`,
    reminder_hour: `Starting soon: your call with ${name}`,
  }[n.kind];
  const mail: TeamMail = {
    subject,
    items: [
      { title: when, detail: n.campaign },
      ...(n.place && n.kind !== 'cancelled' ? [{ title: 'Where', detail: n.place }] : []),
      ...(n.kind === 'cancelled'
        ? [{ title: 'What next', detail: 'Outreach is paused until someone follows up.' }]
        : []),
    ],
    action: { label: `Open ${name}`, url: new URL(`/streamers/${n.streamer.id}`, env.PUBLIC_URL).href },
    settingsUrl: new URL('/settings/notifications', env.PUBLIC_URL).href,
  };
  for (const { email } of team) {
    try {
      checkRecipient({ email, discord_id: null, discord_handle: null }, 'email');
      await send(email, mail);
    } catch (e) {
      // Trying again would send it twice to the others.
      console.error('call email to the team failed', e instanceof Error ? e.message : e);
    }
  }
  return true;
}
