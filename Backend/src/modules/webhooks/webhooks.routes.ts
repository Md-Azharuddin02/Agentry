import { Router, raw, urlencoded } from 'express';
import { bookingPath, signedByCalendly } from '../../calendly/client.js';
import { many, one, pool } from '../../db/pool.js';
import { syncCall } from '../../engine/calls.js';
import { reachGoal, setStatus } from '../../engine/progress.js';
import { AppError } from '../../http/errors.js';

/** Every string anywhere in the payload, so any booking or form tool works. */
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value.trim().toLowerCase()];
  return value && typeof value === 'object' ? Object.values(value).flatMap(strings) : [];
}

/**
 * Answers to a question about Discord: `{ discord: 'ana' }` or `{ label: 'Discord username', value: 'ana' }`.
 * Only those, as a username can be the same word as someone else's first name.
 */
function discordNames(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  const entries = Object.entries(value);
  const asked = !Array.isArray(value) && entries.some(([, v]) => typeof v === 'string' && /discord/i.test(v));
  return entries.flatMap(([key, v]) =>
    typeof v === 'string'
      ? asked || /discord/i.test(key)
        ? [v.trim().toLowerCase().replace(/^@/, '')]
        : []
      : discordNames(v),
  );
}

const page = (title: string, body: string) => `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${title}</title>
<body style="font:16px/1.5 system-ui,sans-serif;margin:0;padding:15vh 1rem;background:#f6f7f5;color:#20242b">
<main style="max-width:26rem;margin:auto;padding:2rem;background:#fff;border:1px solid #e1e3df;border-top:3px solid #d64536;border-radius:6px">
<h1 style="margin:0;font-size:1.25rem">${title}</h1>${body}</main></body></html>`;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Calendly signs the exact bytes it sent, so this has to come before anything that parses the body. */
export const calendlyWebhook = Router().post(
  '/hooks/calendly/:key',
  raw({ type: '*/*', limit: '1mb' }),
  async (req, res) => {
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!signedByCalendly(req.get('Calendly-Webhook-Signature') ?? '', body))
      throw new AppError('UNAUTHENTICATED', 'The signature is not valid');
    const { payload } = JSON.parse(body.toString()) as { payload?: { uri?: unknown } };
    const uri = String(payload?.uri);
    // Only a sign that something changed: Calendly is asked for the booking itself. If that fails, it sends this again.
    if (bookingPath(uri))
      await syncCall(uri).catch((e) => {
        if (!(e instanceof AppError && e.code === 'NOT_FOUND')) throw e;
      });
    res.json({ ok: true });
  },
);

// No session: the token in the URL is the credential (ARCHITECTURE.md §6.3).
export const webhooksRoutes = Router()
  .post('/goal/:token', urlencoded({ extended: false }), async (req, res) => {
    const campaign = await one<{ id: number }>('SELECT id FROM campaigns WHERE webhook_token = $1', [req.params.token]);
    if (!campaign) throw new AppError('NOT_FOUND', 'Unknown webhook');
    // Cal.com can send these to the same address; they aren't bookings.
    const cancelled = /CANCELLED|REJECTED/.test(String(req.body?.triggerEvent ?? ''));
    const found = [...new Set(strings(req.body))];
    const handles = discordNames(req.body);
    const matches = cancelled
      ? []
      : await many<{ id: number }>(
          `SELECT e.id FROM enrollments e JOIN streamers s ON s.id = e.streamer_id
           WHERE e.campaign_id = $1 AND (s.email = ANY($2) OR s.discord_id = ANY($2)
             OR s.unsubscribe_token::text = ANY($2) OR lower(s.discord_handle) = ANY($3))`,
          [campaign.id, found, handles],
        );
    const source = typeof req.query.source === 'string' ? req.query.source.slice(0, 40) : '';
    for (const { id } of matches) await reachGoal(id, `Goal reached: confirmed by ${source || 'your booking tool'}`);
    res.json({ matched: matches.length });
  })
  // Opening the link only asks: mail scanners open links too.
  .get('/unsubscribe/:token', (_req, res) => {
    res.send(
      page(
        'Unsubscribe',
        '<p>Stop getting these messages?</p><form method="post"><button style="font:inherit;font-weight:600;padding:.6rem 1.25rem;border:0;border-radius:6px;background:#bf3a2c;color:#fff;cursor:pointer">Unsubscribe</button></form>',
      ),
    );
  })
  .post('/unsubscribe/:token', async (req, res) => {
    const { token } = req.params;
    const streamer = UUID.test(token)
      ? await one<{ id: number }>(
          'UPDATE streamers SET unsubscribed_at = coalesce(unsubscribed_at, now()) WHERE unsubscribe_token = $1 RETURNING id',
          [token],
        )
      : undefined;
    if (streamer) {
      const { rows } = await pool.query<{ id: number }>(
        "SELECT id FROM enrollments WHERE streamer_id = $1 AND status IN ('active', 'needs_human')",
        [streamer.id],
      );
      for (const { id } of rows) await setStatus(id, 'stopped', 'Stopped: they unsubscribed');
    }
    // The same answer for an unknown link, so it can't be used to test tokens.
    res.send(page("You're unsubscribed", "<p>You won't get any more of these messages.</p>"));
  });
