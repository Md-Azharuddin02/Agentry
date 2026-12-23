import { env } from '../config/env.js';
import { one } from '../db/pool.js';

/** Whether streamers have been sent all the emails we may send in 24 hours. */
export async function emailLimitReached(): Promise<boolean> {
  const sent = await one<{ count: number }>(
    `SELECT count(*)::int AS count FROM messages
     WHERE channel = 'email' AND direction = 'out' AND status = 'sent' AND created_at > now() - interval '24 hours'`,
  );
  return (sent?.count ?? 0) >= env.EMAIL_DAILY_LIMIT;
}
