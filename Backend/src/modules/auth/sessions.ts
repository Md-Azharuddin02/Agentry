import { createHash, randomBytes } from 'node:crypto';
import type { User } from '@agentry/shared';
import type { CookieOptions, Response } from 'express';
import { env } from '../../config/env.js';
import { one, pool } from '../../db/pool.js';

export const COOKIE = 'agentry_session';
const DAYS = 30;
const cookie: CookieOptions = {
  httpOnly: true,
  sameSite: 'lax',
  secure: env.NODE_ENV === 'production',
  path: '/',
};
// Only the hash is stored, so a copy of the database can't be used to sign in.
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export async function startSession(res: Response, userId: number): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  await pool.query('DELETE FROM sessions WHERE expires_at < now()');
  await pool.query(
    `INSERT INTO sessions (token, user_id, expires_at) VALUES ($1, $2, now() + interval '${DAYS} days')`,
    [hash(token), userId],
  );
  res.cookie(COOKIE, token, { ...cookie, maxAge: DAYS * 86_400_000 });
}

/** Saves a new password and signs the person out everywhere, except in the session holding `keepToken`. */
export async function setPassword(userId: number, passwordHash: string, keepToken = ''): Promise<void> {
  await pool.query(
    `WITH changed AS (UPDATE users SET password_hash = $2 WHERE id = $1)
     DELETE FROM sessions WHERE user_id = $1 AND token <> $3`,
    [userId, passwordHash, hash(keepToken)],
  );
}

export async function endSession(res: Response, token: string): Promise<void> {
  await pool.query('DELETE FROM sessions WHERE token = $1', [hash(token)]);
  res.clearCookie(COOKIE, cookie);
}

export const sessionUser = (token: string): Promise<User | undefined> =>
  one<User>(
    `SELECT u.id, u.email, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token = $1 AND s.expires_at > now() AND u.removed_at IS NULL`,
    [hash(token)],
  );
