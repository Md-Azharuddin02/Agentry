import type { NotificationSettings, Ok, Organization, User } from '@agentry/shared';
import { type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { many, one, pool, transaction } from '../../db/pool.js';
import { idParam, invalid, missing, parseBody } from '../../http/errors.js';
import { requireAdmin, userOf } from '../../http/requireUser.js';
import { hashPassword, NewPassword } from '../auth/password.js';
import { setPassword } from '../auth/sessions.js';

const role = z.enum(['admin', 'member'], { error: 'Choose a role.' });
const NewUser = z.object({
  name: z.string({ error: 'Enter a name.' }).trim().min(1, 'Enter a name.').max(80, 'Use a shorter name.'),
  email: z
    .string({ error: 'Enter a valid email address.' })
    .trim()
    .toLowerCase()
    .max(200)
    .pipe(z.email('Enter a valid email address.')),
  password: NewPassword,
  role,
});
const orgName = 'Enter a name of up to 80 characters.';
const OrganizationPatch = z.object({
  name: z.string({ error: orgName }).trim().min(1, orgName).max(80, orgName).optional(),
  timezone: z
    .string({ error: 'Choose a time zone.' })
    .refine((v) => v === 'UTC' || Intl.supportedValuesOf('timeZone').includes(v), 'Choose a time zone.')
    .optional(),
});
const onOff = z.boolean({ error: 'Choose on or off for each email.' });
const Notifications = z.object({
  needs_reply: onOff,
  failures: onOff,
  connections: onOff,
  calls: onOff,
  daily_summary: onOff,
});

/** Nobody can change their own role or remove themselves, so there is always an admin left. */
function teammateId(req: Request, res: Response): number {
  const id = idParam(req, 'Team member');
  if (id === userOf(res).id) throw invalid("You can't change your own access. Ask another admin.");
  return id;
}

export const usersRoutes = Router()
  .get('/users', async (_req, res) => {
    res.json(await many<User>('SELECT id, email, name, role FROM users WHERE removed_at IS NULL ORDER BY id'));
  })
  .post('/users', requireAdmin, async (req, res) => {
    const input = parseBody(NewUser, req.body);
    const user = await one<User>(
      `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) WHERE removed_at IS NULL DO NOTHING RETURNING id, email, name, role`,
      [input.name, input.email, await hashPassword(input.password), input.role],
    );
    if (!user) throw invalid('That email already has an account');
    res.json(user);
  })
  .patch('/users/:id', requireAdmin, async (req, res) => {
    const id = teammateId(req, res);
    const user = await one<User>(
      'UPDATE users SET role = $2 WHERE id = $1 AND removed_at IS NULL RETURNING id, email, name, role',
      [id, parseBody(z.object({ role }), req.body).role],
    );
    if (!user) throw missing('Team member');
    res.json(user);
  })
  .put('/users/:id/password', requireAdmin, async (req, res) => {
    const id = teammateId(req, res);
    const { password } = parseBody(z.object({ password: NewPassword }), req.body);
    if (!(await one('SELECT 1 FROM users WHERE id = $1 AND removed_at IS NULL', [id]))) throw missing('Team member');
    await setPassword(id, await hashPassword(password));
    res.json({ ok: true } satisfies Ok);
  })
  .delete('/users/:id', requireAdmin, async (req, res) => {
    const id = teammateId(req, res);
    await transaction(async (db) => {
      const { rowCount } = await db.query('UPDATE users SET removed_at = now() WHERE id = $1 AND removed_at IS NULL', [
        id,
      ]);
      if (!rowCount) throw missing('Team member');
      await db.query('DELETE FROM sessions WHERE user_id = $1', [id]);
      await db.query('UPDATE campaigns SET owner_id = NULL WHERE owner_id = $1', [id]);
    });
    res.json({ ok: true } satisfies Ok);
  })
  .get('/organization', async (_req, res) => {
    res.json(await one<Organization & object>('SELECT name, timezone FROM organization'));
  })
  .patch('/organization', requireAdmin, async (req, res) => {
    const { name, timezone } = parseBody(OrganizationPatch, req.body);
    res.json(
      await one(
        'UPDATE organization SET name = coalesce($1, name), timezone = coalesce($2, timezone) RETURNING name, timezone',
        [name, timezone],
      ),
    );
  })
  .get('/notifications', async (_req, res) => {
    const row = await one<{ notifications: NotificationSettings }>('SELECT notifications FROM users WHERE id = $1', [
      userOf(res).id,
    ]);
    res.json(row?.notifications);
  })
  .put('/notifications', async (req, res) => {
    const settings: NotificationSettings = parseBody(Notifications, req.body);
    await pool.query('UPDATE users SET notifications = $2 WHERE id = $1', [userOf(res).id, settings]);
    res.json(settings);
  });
