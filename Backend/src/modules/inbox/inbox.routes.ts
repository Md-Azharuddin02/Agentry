import type { InboxItem, Ok } from '@agentry/shared';
import { Router } from 'express';
import { many, pool } from '../../db/pool.js';
import { idParam, missing } from '../../http/errors.js';
import { userOf } from '../../http/requireUser.js';
import { MESSAGE } from '../streamers/streamers.routes.js';

export const inboxRoutes = Router()
  .get('/inbox', async (req, res) => {
    res.json(
      await many<InboxItem>(
        `SELECT ${MESSAGE}, s.name, e.status AS enrollment_status, c.name AS campaign_name, c.id AS campaign_id
         FROM messages m JOIN streamers s ON s.id = m.streamer_id
         LEFT JOIN enrollments e ON e.id = m.enrollment_id LEFT JOIN campaigns c ON c.id = e.campaign_id
         WHERE m.direction = 'in' AND ($1 OR NOT m.handled) AND ($2::int IS NULL OR c.owner_id = $2)
         ORDER BY m.created_at DESC, m.id DESC LIMIT 200`,
        [Boolean(req.query.all), req.query.mine ? userOf(res).id : null],
      ),
    );
  })
  .post('/messages/:id/handled', async (req, res) => {
    const { rowCount } = await pool.query("UPDATE messages SET handled = true WHERE id = $1 AND direction = 'in'", [
      idParam(req, 'Message'),
    ]);
    if (!rowCount) throw missing('Message');
    res.json({ ok: true } satisfies Ok);
  });
