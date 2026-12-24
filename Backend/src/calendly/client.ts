import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { CallType, SystemStatus } from '@agentry/shared';
import { z } from 'zod';
import { env, features } from '../config/env.js';
import { AppError } from '../http/errors.js';

const TIMEOUT_MS = 8_000;
const CHECK_MS = 10 * 60_000;
/** Signatures older than this are refused. Calendly signs every attempt anew. */
const SIGNATURE_SECONDS = 180;

export const calendlyStatus: SystemStatus['calendly'] = {
  enabled: features.calendly,
  connected: false,
  live: false,
  error: null,
};

const Invitee = z.object({
  uri: z.string(),
  event: z.string(),
  status: z.enum(['active', 'canceled']),
  email: z.string(),
  timezone: z.string().nullish(),
  created_at: z.iso.datetime(),
  tracking: z.object({ utm_content: z.string().nullish() }).nullish(),
  old_invitee: z.string().nullish(),
  new_invitee: z.string().nullish(),
  reschedule_url: z.url(),
  cancel_url: z.url(),
});
const Event = z.object({
  status: z.enum(['active', 'canceled']),
  start_time: z.iso.datetime(),
  end_time: z.iso.datetime(),
  location: z.object({ join_url: z.string().nullish(), location: z.string().nullish() }).nullish(),
});
const EventTypes = z.object({
  collection: z.array(
    z.object({ uri: z.string(), name: z.string().nullable(), duration: z.number(), scheduling_url: z.url() }),
  ),
});
const Me = z.object({ uri: z.string(), current_organization: z.string() });
const Webhooks = z.object({
  collection: z.array(z.object({ uri: z.string(), callback_url: z.string(), state: z.string() })),
});
export type Booking = z.infer<typeof Invitee> & { details: z.infer<typeof Event> };

const unreachable = "Agentry can't reach Calendly right now.";
class MissingPermission extends AppError {
  constructor() {
    super(
      'CHANNEL_ERROR',
      'The Calendly token is missing permissions. Make a new one with users:read, event_types:read, scheduled_events:read and webhooks:write.',
    );
  }
}

/** Every call to Calendly. The path is always ours or checked, so the token only ever goes to Calendly. */
async function request(method: string, path: string, body?: unknown): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(env.CALENDLY_API_URL + path, {
      method,
      headers: { authorization: `Bearer ${env.CALENDLY_TOKEN}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    console.error('calendly is unreachable', e);
    throw new AppError('CHANNEL_ERROR', unreachable);
  }
  if (res.status === 401) {
    calendlyStatus.connected = false;
    calendlyStatus.error = 'Calendly rejected the access token.';
  }
  if (res.status === 404) throw new AppError('NOT_FOUND', 'Calendly has no such booking.');
  if (!res.ok) {
    console.error(`calendly ${method} ${path.split('?')[0]} failed`, res.status, (await res.text()).slice(0, 500));
    if (res.status === 403) throw new MissingPermission();
    throw new AppError('CHANNEL_ERROR', calendlyStatus.error ?? unreachable);
  }
  return res.status === 204 ? undefined : res.json();
}
const Envelope = z.object({ resource: z.unknown() });
const resource = async <T extends z.ZodType>(schema: T, path: string): Promise<z.infer<T>> =>
  schema.parse(Envelope.parse(await request('GET', path)).resource);

/** The path of a booking, from Calendly's address for it. Undefined for anything else. */
export const bookingPath = (uri: string) =>
  uri.match(/^https:\/\/api\.calendly\.com(?:\/api\/v2)?(\/scheduled_events\/[\w-]+\/invitees\/[\w-]+)$/)?.[1];

/** The booking as it is now. When it was moved, the one it was moved to. */
export async function getBooking(uri: string): Promise<Booking> {
  let next: string | null | undefined = uri;
  for (let moves = 0; moves < 20; moves++) {
    const path = bookingPath(next);
    if (!path) break;
    const invitee: z.infer<typeof Invitee> = await resource(Invitee, path);
    if (invitee.new_invitee) {
      next = invitee.new_invitee;
      continue;
    }
    return { ...invitee, details: await resource(Event, path.replace(/\/invitees\/.*/, '')) };
  }
  throw new AppError('NOT_FOUND', 'Calendly has no such booking.');
}

let me: Promise<z.infer<typeof Me>> | undefined;
const owner = () => {
  me ??= resource(Me, '/users/me').catch((e) => {
    me = undefined;
    throw e;
  });
  return me;
};

/** A token without `users:read` can't ask whose it is, but says so itself. */
async function userUri(): Promise<string> {
  try {
    return (await owner()).uri;
  } catch (e) {
    if (!(e instanceof MissingPermission)) throw e;
    try {
      const claims = JSON.parse(Buffer.from(env.CALENDLY_TOKEN?.split('.')[1] ?? '', 'base64url').toString());
      return `https://api.calendly.com/users/${z.object({ user_uuid: z.string() }).parse(claims).user_uuid}`;
    } catch {
      throw e;
    }
  }
}

/** The meetings of the account the token belongs to. */
export async function callTypes(): Promise<CallType[]> {
  if (!features.calendly) throw new AppError('CHANNEL_ERROR', "Calendly isn't connected yet.");
  const user = encodeURIComponent(await userUri());
  // shortcut: the first 100 meetings, follow the pages when someone has more.
  const { collection } = EventTypes.parse(await request('GET', `/event_types?active=true&count=100&user=${user}`));
  return collection.map((t) => ({
    id: t.uri,
    name: t.name ?? 'Untitled meeting',
    minutes: t.duration,
    url: t.scheduling_url,
  }));
}

// ---------- webhook ----------
// Made from the token, so there is no second secret to set up and a new token gets a new key.
const signingKey = createHmac('sha256', env.CALENDLY_TOKEN ?? '')
  .update('agentry webhook')
  .digest('hex');
const hookBase = new URL('/hooks/calendly/', env.PUBLIC_URL).href;
/** Calendly never shows the key again, so the address says which key it was made with. */
const hookUrl = hookBase + createHash('sha256').update(signingKey).digest('hex').slice(0, 16);

export function signedByCalendly(header: string, body: Buffer, now = Date.now()): boolean {
  if (!features.calendly) return false;
  const { t = '', v1 = '' } = Object.fromEntries(header.split(',').map((part) => part.trim().split('=')));
  const expected = createHmac('sha256', signingKey).update(`${t}.`).update(body).digest();
  const given = Buffer.from(v1, 'hex');
  return (
    given.length === expected.length &&
    timingSafeEqual(given, expected) &&
    Math.abs(now / 1000 - Number(t)) <= SIGNATURE_SECONDS
  );
}

/** Makes sure Calendly tells this server about bookings. Safe to repeat. */
async function subscribe(): Promise<void> {
  const { uri: user, current_organization: organization } = await owner();
  const query = new URLSearchParams({ user, organization, scope: 'user', count: '100' });
  const { collection } = Webhooks.parse(await request('GET', `/webhook_subscriptions?${query}`));
  const ours = collection.filter((w) => w.callback_url.startsWith(hookBase));
  const good = ours.find((w) => w.callback_url === hookUrl && w.state === 'active');
  // Calendly turns a subscription off after a day of failures; it has to be made again.
  for (const old of ours)
    if (old !== good) await request('DELETE', `/webhook_subscriptions/${old.uri.split('/').pop()}`);
  if (!good)
    await request('POST', '/webhook_subscriptions', {
      url: hookUrl,
      events: ['invitee.created', 'invitee.canceled'],
      user,
      organization,
      scope: 'user',
      signing_key: signingKey,
    });
}

export async function checkCalendly(): Promise<void> {
  try {
    // Asked again every time, so a token that was revoked is noticed.
    me = undefined;
    calendlyStatus.error = null;
    await callTypes();
    calendlyStatus.connected = true;
  } catch (e) {
    calendlyStatus.connected = false;
    calendlyStatus.live = false;
    calendlyStatus.error = e instanceof AppError ? e.message : unreachable;
    return;
  }
  // Calendly can't reach a computer at home.
  if (!hookUrl.startsWith('https:')) return;
  calendlyStatus.live = await subscribe().then(
    () => true,
    () => false,
  );
}

export function startCalendly(): void {
  if (!features.calendly) return;
  void checkCalendly();
  setInterval(checkCalendly, CHECK_MS).unref();
}
