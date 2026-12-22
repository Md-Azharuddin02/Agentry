import type { Channel, NotificationSettings } from '@agentry/shared';
import { sendTeamEmail } from '../channels/email.js';
import { channels } from '../channels/index.js';
import type { TeamMail } from '../channels/template.js';
import { env, features } from '../config/env.js';
import { many, one } from '../db/pool.js';

type Send = (to: string, mail: TeamMail) => Promise<void>;
const link = (path: string) => new URL(path, env.PUBLIC_URL).href;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

async function email(kind: keyof NotificationSettings, news: Omit<TeamMail, 'settingsUrl'>, send: Send): Promise<void> {
  const team = await many<{ email: string }>(
    'SELECT email FROM users WHERE removed_at IS NULL AND (notifications->>$1)::boolean',
    [kind],
  );
  const mail = { ...news, settingsUrl: link('/settings/notifications') };
  for (const { email: to } of team) await send(to, mail).catch((e) => console.error(`${kind} email failed`, e.message));
}

const down = new Map<Channel, { since: number; told: boolean }>();

async function checkConnections(send: Send): Promise<void> {
  for (const [name, adapter] of Object.entries(channels) as [Channel, (typeof channels)[Channel]][]) {
    const error = adapter?.status.error;
    if (!error) {
      down.delete(name);
      continue;
    }
    const outage = down.get(name) ?? { since: Date.now(), told: false };
    down.set(name, outage);
    // Short drops mend themselves.
    if (outage.told || Date.now() - outage.since < 5 * 60_000) continue;
    outage.told = true;
    const label = name === 'email' ? 'Email' : 'Discord';
    await email(
      'connections',
      {
        subject: `${label} stopped working`,
        items: [{ title: error }],
        action: { label: 'Check connections', url: link('/settings/connections') },
      },
      send,
    );
  }
}

/** Emails teammates about what happened since the last round, at most every five minutes. */
export async function notifyTeam(
  send: Send | undefined = features.emailOut ? sendTeamEmail : undefined,
): Promise<void> {
  if (!send) return;
  await checkConnections(send);

  // The update is the claim: two instances can't both send the same round.
  const round = await one<{ since: Date; until: Date }>(
    `UPDATE organization o SET notified_at = now() FROM (SELECT notified_at FROM organization FOR UPDATE) last
     WHERE last.notified_at < now() - interval '5 minutes' RETURNING last.notified_at AS since, o.notified_at AS until`,
  );
  if (round) {
    const range = [round.since, round.until];
    const waiting = await many<{ name: string; summary: string }>(
      `SELECT s.name, m.summary FROM messages m
       JOIN enrollments e ON e.id = m.enrollment_id AND e.status = 'needs_human' JOIN streamers s ON s.id = m.streamer_id
       WHERE m.direction = 'in' AND NOT m.handled AND m.created_at > $1 AND m.created_at <= $2 ORDER BY m.created_at`,
      range,
    );
    if (waiting.length)
      await email(
        'needs_reply',
        {
          subject:
            waiting.length === 1 ? `${waiting[0]?.name} needs a reply` : `${waiting.length} streamers need a reply`,
          items: waiting.map((w) => ({ title: w.name, detail: w.summary })),
          action: { label: 'Open the inbox', url: link('/inbox') },
        },
        send,
      );
    const failed = await many<{ name: string; error: string }>(
      `SELECT s.name, coalesce(e.error, 'Unknown error') AS error FROM enrollments e JOIN streamers s ON s.id = e.streamer_id
       WHERE e.status = 'failed' AND e.updated_at > $1 AND e.updated_at <= $2 ORDER BY e.updated_at`,
      range,
    );
    if (failed.length)
      await email(
        'failures',
        {
          subject: `${plural(failed.length, 'workflow', 'workflows')} stopped because of a failed message`,
          items: failed.map((f) => ({ title: f.name, detail: f.error })),
          action: { label: 'See what failed', url: link('/logs') },
        },
        send,
      );
  }
  await dailySummary(send);
}

async function dailySummary(send: Send): Promise<void> {
  const claimed = await one<{ day: string; timezone: string }>(
    `UPDATE organization SET summary_date = (now() AT TIME ZONE timezone)::date
     WHERE extract(hour FROM now() AT TIME ZONE timezone) BETWEEN 9 AND 11
       AND summary_date IS DISTINCT FROM (now() AT TIME ZONE timezone)::date
     RETURNING to_char(summary_date - 1, 'YYYY-MM-DD') AS day, timezone`,
  );
  if (!claimed) return;
  const day = await one<{ sent: number; replies: number; goals: number; failed: number }>(
    `WITH d AS (SELECT $1::timestamp AT TIME ZONE $2 AS a, ($1::timestamp + interval '1 day') AT TIME ZONE $2 AS b)
     SELECT
       (SELECT count(*)::int FROM messages WHERE direction = 'out' AND status = 'sent' AND created_at >= a AND created_at < b) AS sent,
       (SELECT count(*)::int FROM messages WHERE direction = 'in' AND created_at >= a AND created_at < b) AS replies,
       (SELECT count(*)::int FROM enrollments WHERE goal_at >= a AND goal_at < b) AS goals,
       (SELECT count(*)::int FROM messages WHERE status = 'failed' AND created_at >= a AND created_at < b) AS failed
     FROM d`,
    [claimed.day, claimed.timezone],
  );
  if (!day) return;
  const lines = [
    plural(day.sent, 'message sent', 'messages sent'),
    plural(day.replies, 'reply received', 'replies received'),
    plural(day.goals, 'goal reached', 'goals reached'),
    plural(day.failed, 'message failed', 'messages failed'),
  ];
  await email(
    'daily_summary',
    {
      subject: `Outreach on ${new Date(claimed.day).toLocaleDateString('en-GB', { dateStyle: 'long', timeZone: 'UTC' })}`,
      items: lines.map((title) => ({ title })),
      action: { label: 'Open the dashboard', url: link('/') },
    },
    send,
  );
}
