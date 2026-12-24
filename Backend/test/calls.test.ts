// First, because it puts the settings in place.
import './fakeCalendly.js';
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import type { Sequence } from '@agentry/shared';
import { calendlyStatus, checkCalendly } from '../src/calendly/client.js';
import type { TeamMail } from '../src/channels/template.js';
import { PermanentSendError } from '../src/channels/types.js';
import { env } from '../src/config/env.js';
import { many, one, pool } from '../src/db/pool.js';
import { sendCallNotices } from '../src/engine/calls.js';
import { tick } from '../src/engine/index.js';
import { appUrl, book, calendly, cancel, inviteeUri, move, sign } from './fakeCalendly.js'; // first: it sets the settings
import { base, type Client, type Reply, signIn, start, stop, stubChannel } from './helpers.js';

let admin: Client;
let email: ReturnType<typeof stubChannel>;
let discord: ReturnType<typeof stubChannel>;
let team: { to: string; mail: TeamMail }[];
before(async () => {
  await start();
  admin = await signIn();
});
after(stop);
beforeEach(async () => {
  await pool.query('TRUNCATE campaigns, streamers RESTART IDENTITY CASCADE');
  await pool.query(`UPDATE users SET notifications = notifications || '{"calls":true}'`);
  Object.assign(env, { TEST_RECIPIENTS_ONLY: false });
  Object.assign(calendly, { bookings: new Map(), hooks: [], created: [], broken: 0 });
  email = stubChannel('email');
  discord = stubChannel('discord');
  team = [];
});

const T1 = 'https://api.calendly.com/event_types/T1';
const answers = { name: 'Ana' };
const setup = {
  enabled: true,
  title: 'Welcome',
  intro: '',
  fields: [{ id: 'name', type: 'text', label: 'Name', required: true }],
  call: { id: T1 },
};
/** Link → wait → form? No: remind. Yes: → wait → call? No: remind. Yes: thanks. */
const chase: Sequence = {
  steps: [
    { id: 't', type: 'trigger', next: 'm1' },
    { id: 'm1', type: 'message', channel: 'email', subject: 's', body: '{{onboarding_link}}', next: 'w1' },
    { id: 'w1', type: 'wait', days: 2, next: 'form' },
    { id: 'form', type: 'condition', check: 'form_submitted', yes: 'w2', no: 'm2' },
    { id: 'm2', type: 'message', channel: 'email', subject: 's', body: 'Please send the form', next: 'w2' },
    { id: 'w2', type: 'wait', days: 2, next: 'call' },
    { id: 'call', type: 'condition', check: 'call_booked', yes: 'm4', no: 'm3' },
    { id: 'm3', type: 'message', channel: 'email', subject: 's', body: 'Please book', next: 'end' },
    { id: 'm4', type: 'message', channel: 'email', subject: 's', body: 'See you then', next: 'end' },
    { id: 'end', type: 'stop' },
  ],
};

const visitor = async (method: string, path: string, body?: unknown): Promise<Reply> => {
  const r = await fetch(`${base}/api/portal/${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
};
async function campaign(sequence?: Sequence, onboarding: object = setup): Promise<number> {
  const { id } = (await admin('POST', '/campaigns', { name: 'Winter' })).body;
  assert.equal((await admin('PUT', `/campaigns/${id}/onboarding`, onboarding)).status, 200);
  await admin('POST', `/campaigns/${id}/streamers`, {
    rows: [
      { name: 'Ana Plays', email: 'ana@x.test' },
      { name: 'Ben Live', email: 'ben@x.test', discord: 'benlive' },
    ],
  });
  if (sequence) {
    await admin('PUT', `/campaigns/${id}/workflow`, sequence);
    assert.equal((await admin('POST', `/campaigns/${id}/workflow/publish`)).status, 200);
    assert.equal((await admin('POST', `/campaigns/${id}/launch`)).status, 200);
  }
  return id;
}
/** A streamer who has sent the form. Returns their token and the reference Calendly gets. */
async function ready(id = 1): Promise<{ token: string; ref: string }> {
  const token = (await admin('POST', `/enrollments/${id}/onboarding/link`)).body.link.split('/').pop();
  assert.equal((await visitor('POST', `${token}/form`, { answers })).status, 200);
  const url = new URL((await visitor('GET', token)).body.call.booking_url);
  return { token, ref: url.searchParams.get('utm_content') ?? '' };
}
const webhook = async (uri: string, event = 'invitee.created', header?: string) => {
  const body = JSON.stringify({ event, payload: { uri, name: 'Zoë' } });
  const r = await fetch(`${base}/hooks/calendly/any`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'Calendly-Webhook-Signature': header ?? sign(body) },
    body,
  });
  await r.body?.cancel();
  return r.status;
};
const onboarding = async (id = 1) => (await admin('GET', `/enrollments/${id}/onboarding`)).body;
const enrollment = (id = 1) =>
  one<{ status: string; step_id: string | null; goal_at: Date | null }>('SELECT * FROM enrollments WHERE id = $1', [
    id,
  ]);
const events = async (id = 1) =>
  (await many<{ text: string }>('SELECT text FROM events WHERE enrollment_id = $1 ORDER BY id', [id])).map(
    (e) => e.text,
  );
const notices = () => sendCallNotices(async (to, mail) => void team.push({ to, mail }));
const due = (kind: string) =>
  pool.query('UPDATE call_notices SET due_at = now() WHERE kind = $1 AND done_at IS NULL', [kind]);
const pending = async () =>
  (
    await many<{ n: string }>("SELECT kind || ' ' || audience AS n FROM call_notices WHERE done_at IS NULL ORDER BY 1")
  ).map((r) => r.n);
const drain = async () => {
  while ((await tick()) > 0);
};

test('setup: the call comes from Calendly, and a made-up one is refused', async () => {
  const id = await campaign();
  const call = { id: T1, name: 'Intro call', minutes: 30, url: 'https://calendly.com/a/intro' };
  assert.deepEqual((await admin('GET', '/calendly/event-types')).body, [call]);
  assert.deepEqual((await admin('GET', `/campaigns/${id}/onboarding`)).body.call, call);
  const put = (body: object) => admin('PUT', `/campaigns/${id}/onboarding`, body);
  assert.equal((await put({ ...setup, call: { id: 'x', url: 'https://evil.test' } })).status, 400);
  assert.equal((await put({ ...setup, fields: [] })).status, 200, 'a call alone is enough');
  calendly.broken = 500;
  assert.deepEqual((await put(setup)).body.call, call, 'saving still works when Calendly is down');
  assert.equal((await put({ ...setup, call: { id: 'other' } })).status, 502);
  const { call: _none, ...formOnly } = setup;
  assert.equal((await put(formOnly)).body.call, undefined);
  assert.equal((await fetch(`${base}/api/calendly/event-types`)).status, 401);
});

test('form, then call: each part moves the workflow on, and only what is missing is chased', async () => {
  await campaign(chase);
  await drain();
  const token = email.sent[0]?.body.split('/welcome/')[1] ?? '';
  const locked = (await visitor('GET', token)).body;
  assert.deepEqual(locked.call, { minutes: 30, booking_url: null, booked: null }, 'the form comes first');

  await visitor('POST', `${token}/form`, { answers });
  assert.equal((await onboarding()).status, 'form_submitted');
  await drain();
  assert.deepEqual([(await enrollment())?.status, (await enrollment())?.step_id], ['active', 'w2'], 'no form reminder');
  assert.equal((await enrollment())?.goal_at, null);

  const { call } = (await visitor('GET', token)).body;
  const url = new URL(call.booking_url);
  assert.equal(url.origin + url.pathname, 'https://calendly.com/a/intro');
  assert.doesNotMatch(url.href, new RegExp(token), 'Calendly never gets the private link');

  const uri = book('A1', url.searchParams.get('utm_content'), 72);
  assert.equal((await visitor('POST', `${token}/call`, { invitee: uri })).status, 200);
  await drain();
  assert.equal(email.sent.at(-1)?.body, 'See you then');
  assert.equal(email.sent.filter((m) => /Please/.test(m.body)).length, 0);
  assert.equal((await enrollment())?.status, 'completed');
  assert.equal((await onboarding()).status, 'call_booked');
  const page = (await visitor('GET', token)).body.call;
  assert.equal(page.booking_url, null, 'no second booking');
  assert.equal(page.booked.reschedule_url, 'https://calendly.com/reschedulings/A1');

  await pool.query("UPDATE calls SET starts_at = now() - interval '1 hour', ends_at = now() - interval '30 minutes'");
  assert.equal((await onboarding()).status, 'completed', 'once the call is over');
});

test('a webhook is believed only with a fresh, correct signature', async () => {
  await campaign();
  const { ref } = await ready();
  const uri = book('A1', ref, 72);
  const body = JSON.stringify({ event: 'invitee.created', payload: { uri, name: 'Zoë' } });
  for (const [header, why] of [
    ['', 'missing'],
    ['nonsense', 'malformed'],
    [sign(body, Date.now(), 'another key'), 'wrong key'],
    [sign(`${body} `), 'another body'],
    [sign(body, Date.now() - 10 * 60_000), 'old'],
    [`t=${Math.floor(Date.now() / 1000)},v1=`, 'empty'],
  ] as const)
    assert.equal(await webhook(uri, 'invitee.created', header), 401, why);
  assert.equal((await onboarding()).call, null);
  assert.equal(await webhook(uri), 200);
  assert.equal((await onboarding()).status, 'call_booked');
});

test('the same booking from the page and three webhooks counts once', async () => {
  await campaign();
  const { token, ref } = await ready();
  const uri = book('A1', ref, 72);
  const replies = await Promise.all([
    visitor('POST', `${token}/call`, { invitee: uri }),
    webhook(uri),
    webhook(uri),
    webhook(uri),
  ]);
  assert.deepEqual([replies[0].status, ...replies.slice(1)], [200, 200, 200, 200]);
  assert.equal((await many('SELECT 1 FROM calls')).length, 1);
  assert.equal((await many('SELECT 1 FROM call_notices')).length, 6);
  const log = await events();
  assert.equal(log.filter((t) => t.startsWith('Call booked')).length, 1);
  assert.equal(log.filter((t) => t.startsWith('Goal reached')).length, 1);
});

test("nobody can claim a booking that isn't theirs, or point us elsewhere", async () => {
  await campaign();
  const ana = await ready(1);
  const ben = await ready(2);
  const bens = book('B1', ben.ref, 72);
  const post = (invitee: unknown) => visitor('POST', `${ana.token}/call`, { invitee });
  assert.equal((await post(bens)).status, 400, "Ben's booking");
  assert.equal((await post(book('X1', null, 72))).status, 400, 'a booking from elsewhere');
  assert.equal((await post(inviteeUri('nope'))).status, 404);
  for (const bad of [
    'https://evil.test/scheduled_events/E/invitees/I',
    'https://api.calendly.com/users/me',
    '../users/me',
    5,
    null,
  ])
    assert.equal((await post(bad)).status, 400, String(bad));
  assert.equal((await visitor('POST', `${'A'.repeat(32)}/call`, { invitee: bens })).status, 404);
  assert.equal(await webhook(inviteeUri('X1')), 200, 'other bookings on the account are ignored');
  assert.equal((await many('SELECT 1 FROM calls')).length, 0);
  // Calendly's page reports its bookings with this older form of the address.
  assert.equal((await post(book('A1', ana.ref, 72).replace('.com/', '.com/api/v2/'))).status, 200);
});

test('moving a call works in either order, and old reminders go', async () => {
  for (const order of ['cancelled first', 'created first']) {
    await pool.query('TRUNCATE campaigns, streamers RESTART IDENTITY CASCADE');
    calendly.bookings.clear();
    await campaign();
    const { ref } = await ready();
    await webhook(book('A1', ref, 72));
    const moved = move('A1', 'A2', 96);
    const told = [() => webhook(inviteeUri('A1'), 'invitee.canceled'), () => webhook(moved)];
    for (const tell of order === 'created first' ? told.reverse() : told) assert.equal(await tell(), 200);
    const { call, status } = await onboarding();
    assert.equal(status, 'call_booked', order);
    assert.equal(call.reschedule_url, 'https://calendly.com/reschedulings/A2');
    assert.equal((await enrollment())?.status, 'completed', 'a move is not a cancellation');
    assert.deepEqual(await pending(), [
      'moved streamer',
      'moved team',
      'reminder_day streamer',
      'reminder_day team',
      'reminder_hour streamer',
      'reminder_hour team',
    ]);
    assert.equal((await events()).filter((t) => t.startsWith('Call moved')).length, 1);
  }
});

test('cancelling hands the streamer to a person, and they can book again', async () => {
  await campaign();
  const { token, ref } = await ready();
  await webhook(book('A1', ref, 72));
  await notices();
  cancel('A1');
  for (let i = 0; i < 2; i++) assert.equal(await webhook(inviteeUri('A1'), 'invitee.canceled'), 200);
  assert.deepEqual([(await enrollment())?.status, (await enrollment())?.goal_at], ['needs_human', null]);
  assert.equal((await onboarding()).status, 'form_submitted');
  assert.deepEqual(await pending(), ['cancelled team'], 'no reminders for a call that is off');
  await notices();
  assert.equal(team.at(-1)?.mail.subject, 'The call with Ana Plays was cancelled');
  assert.equal((await events()).filter((t) => t.startsWith('Call cancelled')).length, 1);

  assert.ok((await visitor('GET', token)).body.call.booking_url);
  await visitor('POST', `${token}/call`, { invitee: book('A2', ref, 100) });
  assert.equal((await enrollment())?.status, 'completed');

  // Someone the team stopped stays stopped.
  await admin('POST', '/enrollments/1/stop');
  cancel('A2');
  await webhook(inviteeUri('A2'), 'invitee.canceled');
  assert.equal((await enrollment())?.status, 'stopped');
});

test('booking twice keeps the newest, and the team is told', async () => {
  await campaign();
  const { ref } = await ready();
  await webhook(book('A1', ref, 72));
  await webhook(book('A2', ref, 96));
  await webhook(inviteeUri('A1'));
  assert.equal((await onboarding()).call.cancel_url, 'https://calendly.com/cancellations/A2');
  assert.ok((await events()).some((t) => t.startsWith('They booked twice')));
});

test('confirmations and reminders: once each, to both sides, on the right channel', async () => {
  await campaign();
  const ana = await ready(1);
  const ben = await ready(2);
  await webhook(book('A1', ana.ref, 72, { join: 'https://zoom.test/j/1' }));
  await webhook(book('B1', ben.ref, 72));
  await notices();
  await notices();
  assert.equal(email.sent.length, 0, 'Calendly emails the confirmation itself');
  assert.deepEqual(
    discord.sent.map((m) => m.to.name),
    ['Ben Live'],
  );
  assert.match(
    discord.sent[0]?.body ?? '',
    /^Hi Ben,\n\nYour call with Your agency is booked for \w+,? \d+ .*\(Europe\/London\)/,
  );
  assert.deepEqual(team.map((t) => [t.to, t.mail.subject]).sort(), [
    ['admin@a.test', 'Ana Plays booked a call'],
    ['admin@a.test', 'Ben Live booked a call'],
  ]);

  await due('reminder_day');
  await notices();
  await notices();
  assert.equal(email.sent.length, 1);
  assert.equal(email.sent[0]?.to.name, 'Ana Plays');
  assert.match(email.sent[0]?.body ?? '', /Join here: https:\/\/zoom\.test\/j\/1/);
  assert.ok(email.sent[0]?.unsubscribeUrl);
  assert.equal(discord.sent.length, 2);
  assert.equal(team.length, 4);
  const { messages } = (await admin('GET', '/streamers/1')).body;
  assert.equal(messages[0].subject, 'Reminder: your call with Your agency', 'shown in the conversation');
});

test('a call booked late gets no reminder on top of its confirmation', async () => {
  await campaign();
  const { ref } = await ready();
  await webhook(book('A1', ref, 5));
  assert.deepEqual(await pending(), ['booked streamer', 'booked team', 'reminder_hour streamer', 'reminder_hour team']);
  await webhook(book('A2', ref, 1.5));
  assert.deepEqual(await pending(), ['booked streamer', 'booked team']);
});

test('reminders check with Calendly first, and survive it being down', async () => {
  await campaign();
  const ana = await ready(1);
  await webhook(book('A1', ana.ref, 72));
  await notices();
  cancel('A1'); // and no webhook
  await due('reminder_day');
  await notices();
  assert.equal(email.sent.length, 0, 'the call was off');
  assert.equal((await enrollment())?.status, 'needs_human');

  await webhook(book('A2', ana.ref, 72));
  calendly.broken = 500;
  await due('reminder_day');
  await notices();
  assert.equal(email.sent.length, 1);
});

test('what cannot go out now is tried again; what never can is written down', async () => {
  await campaign();
  const { ref } = await ready();
  await webhook(book('A1', ref, 72));
  await notices();
  const again = async () => {
    await due('reminder_day');
    await notices();
  };
  email.connected = false;
  await again();
  email.connected = true;
  email.fail = new Error('timeout');
  await again();
  assert.ok((await pending()).includes('reminder_day streamer'));
  email.fail = new PermanentSendError('their email address was rejected');
  await again();
  assert.ok(!(await pending()).includes('reminder_day streamer'));
  assert.ok((await events()).includes("Couldn't remind them of the call: their email address was rejected"));

  email.fail = undefined;
  await pool.query("UPDATE calls SET starts_at = now() - interval '1 minute'");
  await due('reminder_hour');
  await notices();
  assert.deepEqual(await pending(), []);
  assert.equal(email.sent.length, 0, 'too late to remind');
});

test('unsubscribed streamers, quiet teammates and test mode are respected', async () => {
  await campaign();
  const { ref } = await ready();
  await webhook(book('A1', ref, 72));
  await pool.query('UPDATE streamers SET unsubscribed_at = now()');
  await due('reminder_day');
  Object.assign(env, { TEST_RECIPIENTS_ONLY: true });
  await notices();
  assert.deepEqual([email.sent.length, team.length], [0, 0], 'the admin is not a test recipient');
  Object.assign(env, { TEST_RECIPIENTS_ONLY: false });
  await admin('PUT', '/notifications', {
    needs_reply: true,
    failures: true,
    connections: true,
    calls: false,
    daily_summary: false,
  });
  await due('reminder_hour');
  await notices();
  assert.equal(team.length, 0);
});

test('Calendly is told where to send news, once, and a bad token is reported', async () => {
  calendly.hooks = [
    {
      uri: 'https://api.calendly.com/webhook_subscriptions/OLD',
      callback_url: `${appUrl}/hooks/calendly/old`,
      state: 'active',
    },
    {
      uri: 'https://api.calendly.com/webhook_subscriptions/ELSE',
      callback_url: 'https://other.test/x',
      state: 'active',
    },
  ];
  await checkCalendly();
  await checkCalendly();
  assert.equal(calendly.created.length, 1);
  assert.deepEqual(calendly.created[0]?.events, ['invitee.created', 'invitee.canceled']);
  assert.deepEqual(
    calendly.hooks.map((h) => h.uri.split('/').pop()),
    ['ELSE', 'W1'],
    "other tools' webhooks stay",
  );
  const body = JSON.stringify({ event: 'x', payload: { uri: 'x', name: 'Zoë' } });
  const header = sign(body, Date.now(), calendly.created[0]?.signing_key);
  assert.equal(await webhook('x', 'x', header), 200, 'signed with the key we gave');
  assert.deepEqual((await admin('GET', '/status')).body.calendly, {
    enabled: true,
    connected: true,
    live: true,
    error: null,
  });

  const mine = calendly.hooks.find((h) => h.uri.endsWith('W1'));
  if (mine) mine.state = 'disabled';
  await checkCalendly();
  assert.equal(calendly.created.length, 2, 'turned off by Calendly, so made again');

  calendly.broken = 401;
  await checkCalendly();
  assert.deepEqual(calendlyStatus, {
    enabled: true,
    connected: false,
    live: false,
    error: 'Calendly rejected the access token.',
  });
  assert.equal((await admin('GET', '/calendly/event-types')).body.error.message, 'Calendly rejected the access token.');
  calendly.broken = 0;
  await checkCalendly();
  assert.equal(calendlyStatus.connected, true);
});

test('a token without every permission still offers meetings, and says what is missing', async () => {
  calendly.forbidden = ['/users/me', '/webhook_subscriptions'];
  await checkCalendly();
  assert.deepEqual(calendlyStatus, { enabled: true, connected: true, live: false, error: null });
  assert.equal((await admin('GET', '/calendly/event-types')).body[0].id, T1);

  calendly.forbidden = ['/users/me', '/event_types'];
  await checkCalendly();
  assert.equal(calendlyStatus.connected, false);
  assert.match(calendlyStatus.error ?? '', /missing permissions.*event_types:read/);
  assert.match((await admin('GET', '/calendly/event-types')).body.error.message, /missing permissions/);
  calendly.forbidden = [];
  await checkCalendly();
  assert.deepEqual(calendlyStatus, { enabled: true, connected: true, live: true, error: null });
});
