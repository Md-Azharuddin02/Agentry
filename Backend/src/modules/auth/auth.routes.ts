import type { CurrentUser, Ok, User } from '@agentry/shared';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { one, pool } from '../../db/pool.js';
import { AppError, parseBody } from '../../http/errors.js';
import { userOf } from '../../http/requireUser.js';
import { checkPassword, hashPassword } from './password.js';
import { COOKIE, endSession, startSession } from './sessions.js';

const Login = z.object({
  email: z.string({ error: 'Enter your email.' }).trim().toLowerCase().max(200),
  password: z.string({ error: 'Enter your password.' }).max(200),
});

// shortcut: counted in this process's memory, move to Postgres when the API runs as more than one instance
const WINDOW = 15 * 60_000;
const MAX_TRIES = 10;
const failures = new Map<string, { count: number; until: number }>();

/** Compared against when the email is unknown, so both cases take equally long. */
const nobody = hashPassword('nobody');

export const publicAuthRoutes = Router().post('/auth/login', async (req, res) => {
  const { email, password } = parseBody(Login, req.body);
  const now = Date.now();
  for (const [key, f] of failures) if (f.until < now) failures.delete(key);
  const key = `${req.ip} ${email}`;
  const failed = failures.get(key) ?? { count: 0, until: now + WINDOW };
  if (failed.count >= MAX_TRIES)
    throw new AppError('RATE_LIMITED', 'Too many tries. Wait 15 minutes, then sign in again.');
  // Counted before the slow check, so parallel guesses can't slip through.
  failures.set(key, { ...failed, count: failed.count + 1 });

  const found = await one<User & { password_hash: string }>(
    'SELECT id, email, name, role, password_hash FROM users WHERE email = $1 AND removed_at IS NULL',
    [email],
  );
  const matches = await checkPassword(password, found?.password_hash ?? (await nobody));
  if (!found || !matches) throw new AppError('UNAUTHENTICATED', 'Wrong email or password');
  failures.delete(key);
  await startSession(res, found.id);
  const { password_hash: _, ...user } = found;
  res.json(user satisfies User);
});

export const authRoutes = Router()
  .post('/auth/logout', async (req, res) => {
    await endSession(res, req.cookies[COOKIE]);
    res.json({ ok: true } satisfies Ok);
  })
  .get('/auth/me', async (_req, res) => {
    const org = await one<{ name: string }>('SELECT name FROM organization');
    res.json({ ...userOf(res), organization: org?.name ?? '' } satisfies CurrentUser);
  });

/** Creates the first admin from the environment, only while there are no users at all. */
export async function seedAdmin(): Promise<void> {
  if (await one('SELECT 1 FROM users LIMIT 1')) return;
  const { ADMIN_EMAIL: email, ADMIN_PASSWORD: password } = env;
  if (!email || !password) return console.warn('No users yet: set ADMIN_EMAIL and ADMIN_PASSWORD to create the first.');
  if (password.length < 8 || (env.NODE_ENV === 'production' && password === 'change-me-please'))
    return console.error('First admin not created: choose your own ADMIN_PASSWORD of at least 8 characters.');
  await pool.query("INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, 'admin')", [
    email.trim().toLowerCase(),
    email.split('@')[0],
    await hashPassword(password),
  ]);
  console.log('created the first admin');
}
