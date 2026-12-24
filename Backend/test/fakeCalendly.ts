import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

// A stand-in for Calendly. Import this before anything from src: settings are read once, on import.

const API = 'https://api.calendly.com';
// Calendly's tokens say whose they are, in the middle part.
const token = `x.${Buffer.from(JSON.stringify({ user_uuid: 'U1' })).toString('base64url')}.x`;
export const appUrl = 'https://app.test';

interface Booking {
  id: string;
  ref: string | null;
  start: Date;
  created: Date;
  status: 'active' | 'canceled';
  old?: string;
  new?: string;
  join?: string;
}
export const calendly = {
  bookings: new Map<string, Booking>(),
  hooks: [] as { uri: string; callback_url: string; state: string }[],
  created: [] as { url: string; signing_key: string; events: string[]; scope: string }[],
  /** Answer everything with this status. */
  broken: 0,
  /** Paths the token has no permission for. */
  forbidden: [] as string[],
};
export const inviteeUri = (id: string) => `${API}/scheduled_events/E${id}/invitees/${id}`;

let clock = Date.now();
/** Someone books on Calendly's page. `inHours` from now. */
export function book(id: string, ref: string | null, inHours: number, extra: Partial<Booking> = {}): string {
  clock += 1000;
  const start = new Date(Date.now() + inHours * 3_600_000);
  calendly.bookings.set(id, { id, ref, start, created: new Date(clock), status: 'active', ...extra });
  return inviteeUri(id);
}
export const cancel = (id: string) => Object.assign(calendly.bookings.get(id) ?? {}, { status: 'canceled' });
export function move(from: string, to: string, inHours: number): string {
  Object.assign(cancel(from), { new: to });
  return book(to, calendly.bookings.get(from)?.ref ?? null, inHours, { old: from });
}

const server = createServer(async (req, res) => {
  const reply = (status: number, body?: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(body === undefined ? undefined : JSON.stringify(body));
  };
  let body = '';
  for await (const chunk of req) body += chunk;
  if (calendly.broken) return reply(calendly.broken, { title: 'Broken' });
  if (req.headers.authorization !== `Bearer ${token}`) return reply(401, { title: 'Unauthenticated' });
  const { pathname } = new URL(req.url ?? '/', 'http://x');
  if (calendly.forbidden.includes(pathname)) return reply(403, { title: 'Insufficient scope' });
  const [, event, id] = pathname.match(/^\/scheduled_events\/(\w+)(?:\/invitees\/(\w+))?$/) ?? [];
  if (event) {
    const b = calendly.bookings.get(event.slice(1));
    if (!b) return reply(404, { title: 'Resource Not Found' });
    if (!id)
      return reply(200, {
        resource: {
          status: b.status,
          start_time: b.start.toISOString(),
          end_time: new Date(b.start.getTime() + 30 * 60_000).toISOString(),
          location: { type: 'zoom', join_url: b.join ?? null },
        },
      });
    return reply(200, {
      resource: {
        uri: inviteeUri(b.id),
        event: `${API}/scheduled_events/${event}`,
        status: b.status,
        email: 'booked-with@x.test',
        timezone: 'Europe/London',
        created_at: b.created.toISOString(),
        tracking: { utm_content: b.ref },
        old_invitee: b.old ? inviteeUri(b.old) : null,
        new_invitee: b.new ? inviteeUri(b.new) : null,
        reschedule_url: `https://calendly.com/reschedulings/${b.id}`,
        cancel_url: `https://calendly.com/cancellations/${b.id}`,
      },
    });
  }
  if (pathname === '/users/me')
    return reply(200, { resource: { uri: `${API}/users/U1`, current_organization: `${API}/organizations/O1` } });
  if (pathname === '/event_types')
    return reply(200, {
      collection: [
        {
          uri: `${API}/event_types/T1`,
          name: 'Intro call',
          duration: 30,
          scheduling_url: 'https://calendly.com/a/intro',
        },
      ],
    });
  if (pathname === '/webhook_subscriptions' && req.method === 'GET') return reply(200, { collection: calendly.hooks });
  if (pathname === '/webhook_subscriptions') {
    const made = JSON.parse(body);
    calendly.created.push(made);
    calendly.hooks.push({
      uri: `${API}${pathname}/W${calendly.created.length}`,
      callback_url: made.url,
      state: 'active',
    });
    return reply(201, { resource: {} });
  }
  if (req.method === 'DELETE') {
    calendly.hooks = calendly.hooks.filter((h) => !h.uri.endsWith(pathname));
    return reply(204);
  }
  reply(404, {});
});
server.unref();
// No await in this file: other imports wouldn't wait for it, and would read the settings too early.
server.listen(0);

/** Signed the way Calendly documents it: HMAC-SHA256 of "<t>.<raw body>". */
export function sign(
  body: string,
  at = Date.now(),
  key = createHmac('sha256', token).update('agentry webhook').digest('hex'),
) {
  const t = Math.floor(at / 1000);
  return `t=${t},v1=${createHmac('sha256', key).update(`${t}.${body}`).digest('hex')}`;
}

process.env.CALENDLY_TOKEN = token;
process.env.CALENDLY_API_URL = `http://localhost:${(server.address() as AddressInfo).port}`;
process.env.PUBLIC_URL = appUrl;
