import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import type { Sequence, Step } from '@agentry/shared';
import { catchUp } from '../src/channels/discord.js';
import type { TeamMail } from '../src/channels/template.js';
import { PermanentSendError, SendError } from '../src/channels/types.js';
import { many, one, pool } from '../src/db/pool.js';
import { handleInbound } from '../src/engine/inbound.js';
import { personalLink, tick } from '../src/engine/index.js';
import { notifyTeam } from '../src/engine/notify.js';
import { base, type Client, plan, signIn, start, stop, stubChannel } from './helpers.js';

let admin: Client;
let email: ReturnType<typeof stubChannel>;
let discord: ReturnType<typeof stubChannel>;
let n = 0;

before(async () => {
  await start();
  admin = await signIn();
});
after(stop);
beforeEach(async () => {
  await pool.query('TRUNCATE campaigns, streamers RESTART IDENTITY CASCADE');
  email = stubChannel('email');
  discord = stubChannel('discord');
});

const drain = async () => {
  while ((await tick()) > 0);
};
const row = (id = 1) =>
  one<{
    status: string;
    step_id: string;
    next_run_at: Date | null;
    attempts: number;
    error: string;
    last_intent: string;
  }>('SELECT * FROM enrollments WHERE id = $1', [id]);
const events = async () => (await many<{ text: string }>('SELECT text FROM events ORDER BY id')).map((e) => e.text);
const wake = () => pool.query("UPDATE enrollments SET next_run_at = now() WHERE status = 'active'");
const reply = (body: string, extra = {}) =>
  handleInbound({ channel: 'email', email: 'Ana@x.test', externalId: `in-${++n}`, body, ...extra });

/** Publishes a plan, adds Ana and launches. */
async function launch(
  sequence: Sequence = plan,
  rows = [{ name: 'Ana Plays', email: 'ana@x.test', discord: 'anaplays' }],
) {
  const { body: c } = await admin('POST', '/campaigns', { name: 'Starfall', goal_link: 'https://cal.test/intro' });
  await admin('PUT', `/campaigns/${c.id}/workflow`, sequence);
  assert.equal((await admin('POST', `/campaigns/${c.id}/workflow/publish`)).status, 200);
  await admin('POST', `/campaigns/${c.id}/streamers`, { rows });
  const launched = await admin('POST', `/campaigns/${c.id}/launch`);
  assert.equal(launched.status, 200, JSON.stringify(launched.body));
  return launched.body;
}
const steps = (...list: Step[]): Sequence => ({
  steps: [{ id: 't', type: 'trigger', next: list[0]?.id }, ...list, { id: 'end', type: 'stop' }],
});
const mail = (id: string, next: string): Step => ({
  id,
  type: 'message',
  channel: 'email',
  subject: 's',
  body: id,
  next,
});

test('sends, waits two days, follows up on silence, and finishes', async () => {
  await launch();
  await drain();
  assert.equal(email.sent.length, 1);
  assert.equal(email.sent[0]?.subject, 'Hi Ana');
  assert.equal(email.sent[0]?.body, 'About Starfall');
  assert.match(email.sent[0]?.unsubscribeUrl ?? '', /\/hooks\/unsubscribe\//);
  const waiting = await row();
  assert.equal(waiting?.step_id, 's2');
  assert.ok(Math.abs(Number(waiting?.next_run_at) - Date.now() - 2 * 86_400_000) < 5000);
  await wake();
  await drain();
  assert.equal(email.sent.length, 2);
  assert.ok(email.sent[1]?.inReplyTo, 'follow-ups are threaded');
  assert.equal((await row())?.status, 'ended');
});

test('a clear yes ends the wait and takes the interested path', async () => {
  await launch();
  await drain();
  await reply('Yes, sounds great!');
  await drain();
  assert.equal(discord.sent[0]?.body, 'Book: https://cal.test/intro');
  assert.equal((await row())?.status, 'active', 'they get two days to book');
});

test('a yes does not bring the reminder forward', async () => {
  await launch(
    steps(
      mail('link', 'w'),
      { id: 'w', type: 'wait', days: 2, next: 'done' },
      { id: 'done', type: 'check_goal', yes: 'end', no: 'reminder' },
      mail('reminder', 'end'),
    ),
  );
  await drain();
  await reply('Yes, sounds good!');
  await drain();
  assert.deepEqual([email.sent.length, (await row())?.step_id], [1, 'w']);
  assert.ok(Math.abs(Number((await row())?.next_run_at) - Date.now() - 2 * 86_400_000) < 5000);
  await wake();
  await drain();
  assert.equal(email.sent.at(-1)?.body, 'reminder', 'it still goes out when the two days are over');
});

test('a yes that comes in just before the wait does not skip it either', async () => {
  await launch(
    steps(
      mail('link', 'has'),
      { id: 'has', type: 'condition', check: 'has_email', yes: 'w', no: 'w' },
      {
        id: 'w',
        type: 'wait',
        days: 2,
        next: 'reminder',
      },
      mail('reminder', 'end'),
    ),
  );
  await tick(); // the email is out, the next step hasn't run
  await reply('yes');
  await drain();
  assert.equal(email.sent.length, 1);
});

test('no stops outreach, a question goes to a person, an auto-reply changes nothing', async () => {
  await launch();
  await drain();
  await reply('I am out of office until Monday');
  assert.equal((await row())?.step_id, 's2');
  assert.equal((await admin('GET', '/inbox')).body.length, 0);
  await reply('What does it pay?');
  assert.equal((await row())?.status, 'needs_human');
  assert.equal((await admin('GET', '/inbox')).body.length, 1);
  await reply('no thanks');
  assert.equal((await row())?.status, 'stopped');
  await wake();
  await drain();
  assert.equal(email.sent.length, 1);
});

test('the same reply delivered twice is stored once, and strangers are ignored', async () => {
  await launch();
  await drain();
  await reply('yes', { externalId: 'same' });
  await reply('yes', { externalId: 'same' });
  await reply('hello', { email: 'stranger@x.test' });
  assert.equal((await many("SELECT 1 FROM messages WHERE direction = 'in'")).length, 1);
});

test('a Discord reply is matched by username and the id is kept', async () => {
  await launch();
  await handleInbound({
    channel: 'discord',
    discordId: '111111111111111111',
    discordHandle: 'AnaPlays',
    externalId: 'd1',
    body: 'yes\0',
  });
  assert.equal(
    (await one<{ discord_id: string }>('SELECT discord_id FROM streamers'))?.discord_id,
    '111111111111111111',
  );
});

test('two engines at once never send twice', async () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({ name: `S${i}`, email: `s${i}@x.test`, discord: '' }));
  await launch(plan, rows);
  await Promise.all([drain(), drain(), drain()]);
  assert.equal(email.sent.length, 30);
  assert.equal(new Set(email.sent.map((s) => s.to.email)).size, 30);
});

test('resuming at a message that already went out does not send it again', async () => {
  await launch();
  await drain();
  await admin('POST', '/enrollments/1/resume', { step_id: 's1' });
  await drain();
  assert.equal(email.sent.length, 1);
});

test('temporary failures retry after 1, 5 and 30 minutes, then fail and can be retried', async () => {
  await launch();
  email.fail = new SendError("the email server didn't accept it", '451 try later');
  for (const minutes of [1, 5, 30]) {
    await drain();
    const e = await row();
    assert.equal(e?.status, 'active');
    assert.ok(Math.abs(Number(e?.next_run_at) - Date.now() - minutes * 60_000) < 5000, `${minutes} min`);
    await wake();
  }
  await drain();
  assert.equal((await row())?.status, 'failed');
  const { body: detail } = await admin('GET', '/executions/1');
  assert.equal(detail.error, "Couldn't send the email: the email server didn't accept it");
  assert.equal(detail.error_detail, '451 try later');
  assert.equal((await admin('GET', '/dashboard')).body.failures.length, 1);
  email.fail = undefined;
  await admin('POST', '/enrollments/1/resume', {});
  await drain();
  assert.equal(email.sent.length, 1);
  assert.equal((await row())?.error, null);
});

test('someone who cannot be reached is skipped with a note, and the plan goes on', async () => {
  await launch(steps({ id: 'd', type: 'message', channel: 'discord', body: 'hi', next: 'e' }, mail('e', 'end')));
  discord.fail = new PermanentSendError("they don't accept direct messages from the bot");
  await drain();
  assert.equal(email.sent.length, 1);
  assert.ok((await events()).includes("Skipped the Discord message: they don't accept direct messages from the bot"));
});

test('a lost connection and the daily limit hold messages without using up retries', async () => {
  await launch();
  email.connected = false;
  await drain();
  await wake();
  await drain();
  assert.equal((await row())?.attempts, 0);
  assert.equal((await events()).filter((t) => t === "Waiting: email isn't connected").length, 1);
  email.connected = true;
  await pool.query(
    "INSERT INTO messages (streamer_id, channel, direction, body) SELECT 1, 'email', 'out', '' FROM generate_series(1, 280)",
  );
  await wake();
  await drain();
  assert.equal(email.sent.length, 0);
  assert.ok((await events()).includes('Waiting: the daily email limit has been reached'));
});

test('stopping someone while their message is being sent sticks', async () => {
  await launch();
  email.during = async () => {
    await admin('POST', '/enrollments/1/stop');
  };
  await drain();
  assert.equal((await row())?.status, 'stopped');
});

test('a paused campaign sends nothing until it is launched again', async () => {
  const c = await launch();
  await admin('POST', `/campaigns/${c.id}/pause`);
  await drain();
  assert.equal(email.sent.length, 0);
  await admin('POST', `/campaigns/${c.id}/launch`);
  await drain();
  assert.equal(email.sent.length, 1);
});

test('one early yes does not hurry every later wait', async () => {
  await launch(
    steps(
      mail('a', 'w1'),
      { id: 'w1', type: 'wait', days: 1, next: 'r1' },
      { id: 'r1', type: 'condition', check: 'replied', yes: 'b', no: 'b' },
      mail('b', 'w2'),
      { id: 'w2', type: 'wait', days: 1, next: 'r2' },
      { id: 'r2', type: 'condition', check: 'replied', yes: 'c', no: 'c' },
      mail('c', 'end'),
    ),
  );
  await drain();
  await reply('yes');
  await drain();
  assert.equal(email.sent.length, 2);
  assert.equal((await row())?.step_id, 'w2');
});

const webhook = (token: string, body: unknown) =>
  fetch(`${base}/hooks/goal/${token}?source=cal.com`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
const booking = { triggerEvent: 'BOOKING_CREATED', payload: { attendees: [{ email: 'ANA@x.test' }] } };

test('a booking completes the streamer; cancellations and unknown addresses do not', async () => {
  const c = await launch();
  await drain();
  assert.equal((await webhook('wrong', booking)).status, 404);
  assert.deepEqual(await (await webhook(c.webhook_token, { ...booking, triggerEvent: 'BOOKING_CANCELLED' })).json(), {
    matched: 0,
  });
  assert.deepEqual(await (await webhook(c.webhook_token, booking)).json(), { matched: 1 });
  await webhook(c.webhook_token, booking);
  assert.equal((await row())?.status, 'completed');
  assert.equal((await events()).filter((t) => t === 'Goal reached: confirmed by cal.com').length, 1);
});

test('bookings and forms find people we only know on Discord', async () => {
  const c = await launch(plan, [
    { name: 'Ana', email: '', discord: 'anaplays' },
    { name: 'Bo', email: '', discord: 'alex' },
  ] as never);
  const send = async (body: unknown) => (await (await webhook(c.webhook_token, body)).json()).matched;
  assert.equal(await send({ first_name: 'Alex', source: 'YouTube' }), 0, 'a first name is not a username');
  assert.equal(
    await send({
      data: {
        fields: [
          { label: 'Discord username', value: '@AnaPlays' },
          { label: 'Name', value: 'Alex' },
        ],
      },
    }),
    1,
  );
  const { token } = (await one<{ token: string }>('SELECT unsubscribe_token AS token FROM streamers WHERE id = 2')) ?? {
    token: '',
  };
  const link = new URL(personalLink('https://cal.com/agency/intro?month=1', token));
  assert.equal(link.searchParams.get('metadata[agentry]'), token);
  assert.equal(link.searchParams.get('month'), '1');
  assert.equal(personalLink('https://tally.so/r/x', token), 'https://tally.so/r/x');
  assert.equal(await send({ triggerEvent: 'BOOKING_CREATED', payload: { metadata: { agentry: token } } }), 1);
  assert.equal((await row(2))?.status, 'completed');
});

test('someone who said yes but never finished goes to a person', async () => {
  await launch(
    steps(mail('a', 'w'), { id: 'w', type: 'wait', days: 1, next: 'b' }, mail('b', 'w2'), {
      id: 'w2',
      type: 'wait',
      days: 1,
      next: 'end',
    }),
  );
  await drain();
  await reply('yes');
  await drain();
  await wake();
  await drain();
  assert.equal((await row())?.status, 'active', 'they get two days first');
  await pool.query("UPDATE messages SET created_at = created_at - interval '2 days'");
  await wake();
  await drain();
  assert.equal((await row())?.status, 'needs_human');
  assert.ok((await events()).includes("They said yes, but haven't finished: follow up by hand"));
});

test('Discord replies sent while the bot was offline are read once', async () => {
  await launch(
    steps(
      { id: 'a', type: 'message', channel: 'discord', body: 'hi', next: 'w' },
      { id: 'w', type: 'wait', days: 2, next: 'end' },
    ),
  );
  await drain();
  await pool.query("UPDATE streamers SET discord_id = '77'");
  const from = (id: string, content: string, at: number, bot = false) =>
    ({ id, content, author: { id: '77', username: 'anaplays', bot }, reference: null, createdTimestamp: at }) as never;
  const now = Date.now();
  const read = async () => [
    from('3', 'no thanks', now + 2000),
    from('2', 'hi', now + 1000, true),
    from('1', 'long before we wrote', now - 86_400_000),
  ];
  await catchUp(read, handleInbound);
  await catchUp(read, handleInbound);
  const stored = await many<{ body: string }>("SELECT body FROM messages WHERE direction = 'in'");
  assert.deepEqual(
    stored.map((m) => m.body),
    ['no thanks'],
  );
  assert.equal((await row())?.status, 'stopped');
});

test('a reply goes to the campaign it answers, even when the provider replaced our message id', async () => {
  await launch();
  await drain();
  const first = await one<{ external_id: string }>("SELECT external_id FROM messages WHERE direction = 'out'");
  await launch();
  await drain();
  await reply('no thanks', { inReplyTo: '<new@mailjet>', references: [first?.external_id, '<new@mailjet>'] });
  assert.equal((await row(1))?.status, 'stopped');
  assert.equal((await row(2))?.status, 'active');
});

test('our own email landing in the mailbox is not a reply', async () => {
  await launch();
  await drain();
  const sent = await one<{ external_id: string }>("SELECT external_id FROM messages WHERE direction = 'out'");
  await reply('yes', { externalId: sent?.external_id });
  assert.equal(await one("SELECT 1 FROM messages WHERE direction = 'in'"), undefined);
});

test('a booking jumps to the "booking or form" step and skips the chasing before it', async () => {
  const c = await launch(
    steps(
      mail('a', 'w'),
      { id: 'w', type: 'wait', days: 3, next: 'chase' },
      mail('chase', 'g'),
      { id: 'g', type: 'check_goal', yes: 'thanks', no: 'end' },
      mail('thanks', 'end'),
    ),
  );
  await drain();
  await webhook(c.webhook_token, booking);
  await drain();
  assert.deepEqual(
    email.sent.map((s) => s.body),
    ['a', 'thanks'],
  );
  assert.equal((await row())?.status, 'completed');
});

test('unsubscribing asks first, stops outreach and blocks later emails', async () => {
  await launch();
  await drain();
  const url = new URL(email.sent[0]?.unsubscribeUrl ?? '');
  assert.match(await (await fetch(base + url.pathname)).text(), /Stop getting these messages/);
  assert.equal((await row())?.status, 'active', 'opening the link changes nothing');
  await fetch(base + url.pathname, { method: 'POST' });
  assert.equal((await row())?.status, 'stopped');
  await launch();
  await drain();
  assert.equal(email.sent.length, 1);
  assert.ok((await events()).includes('Skipped the email: they unsubscribed'));
  assert.equal((await fetch(`${base}/hooks/unsubscribe/nonsense`, { method: 'POST' })).status, 200);
});

test('publishing without a step pauses the people on it', async () => {
  const c = await launch();
  await drain();
  await admin('PUT', `/campaigns/${c.id}/workflow`, steps(mail('new', 'end')));
  await admin('POST', `/campaigns/${c.id}/workflow/publish`);
  assert.equal((await row())?.status, 'needs_human');
});

test('a teammate replies by hand: threaded, credited, inbox cleared', async () => {
  await launch();
  await drain();
  await reply('How long is the call?', { subject: 'Re: Hi Ana' });
  assert.equal((await admin('POST', '/enrollments/1/reply', { channel: 'email', body: '15 minutes' })).status, 200);
  const sent = email.sent.at(-1);
  assert.equal(sent?.subject, 'Re: Hi Ana');
  assert.equal(sent?.inReplyTo, `in-${n}`);
  assert.equal(sent?.unsubscribeUrl, undefined);
  assert.equal((await admin('GET', '/inbox')).body.length, 0);
  assert.equal((await admin('GET', '/enrollments/1')).body.messages.at(-1).sent_by, 1);
  email.fail = new PermanentSendError('their email address was rejected');
  const failed = await admin('POST', '/enrollments/1/reply', { channel: 'email', body: 'x' });
  assert.deepEqual(
    [failed.status, failed.body.error.message],
    [502, "Couldn't send: their email address was rejected."],
  );
  assert.deepEqual(await many("SELECT 1 FROM messages WHERE body = 'x'"), [], 'an unsent reply leaves nothing behind');
});

test('someone who unsubscribed cannot be emailed by hand, but Discord still works', async () => {
  await launch();
  await drain();
  const token = (await one<{ t: string }>('SELECT unsubscribe_token AS t FROM streamers'))?.t;
  assert.equal((await admin('GET', '/streamers/1')).body.unsubscribed_at, null);
  assert.equal((await fetch(`${base}/hooks/unsubscribe/${token}`, { method: 'POST' })).status, 200);
  assert.ok((await admin('GET', '/streamers/1')).body.unsubscribed_at, 'the team can see it');
  const refused = await admin('POST', '/enrollments/1/reply', { channel: 'email', body: 'hello again' });
  assert.deepEqual([refused.status, email.sent.length], [409, 1]);
  assert.match(refused.body.error.message, /unsubscribed/);
  assert.equal((await admin('POST', '/enrollments/1/reply', { channel: 'discord', body: 'hi' })).status, 200);
});

test('a database problem never makes a teammate send the same reply twice', async () => {
  await launch();
  await drain();
  const before = email.sent.length;
  const send = () => admin('POST', '/enrollments/1/reply', { channel: 'email', body: 'once' });
  const breakWhen = (rule: string) =>
    pool.query(`ALTER TABLE messages ADD CONSTRAINT broken CHECK (NOT (body = 'once' AND ${rule})) NOT VALID`);
  try {
    await breakWhen("status = 'pending'");
    assert.equal((await send()).status, 500);
    assert.equal(email.sent.length, before, 'it could not be saved, so it was not sent');

    await pool.query('ALTER TABLE messages DROP CONSTRAINT broken');
    await breakWhen("status = 'sent'");
    assert.equal((await send()).status, 200, 'it went out, so it is not reported as failed');
    assert.equal(email.sent.length, before + 1);
  } finally {
    await pool.query('ALTER TABLE messages DROP CONSTRAINT IF EXISTS broken');
  }
});

test('a stalled database sends nothing late, and does not hold up a reply that went out', {
  timeout: 20_000,
}, async () => {
  await launch(plan, [
    { name: 'Ana Plays', email: 'ana@x.test', discord: 'anaplays' },
    { name: 'Bo Plays', email: 'bo@x.test', discord: 'boplays' },
  ]);
  await drain();
  email.sent.length = 0;
  const db = await pool.connect();
  const freeze = (id: number) => db.query('SELECT 1 FROM enrollments WHERE id = $1 FOR UPDATE', [id]);
  try {
    await db.query('BEGIN');
    await freeze(1); // Ana's reply can't be saved
    email.during = async () => void (await freeze(2)); // Bo's can't be recorded once it is out
    const ana = admin('POST', '/enrollments/1/reply', { channel: 'email', body: 'late' });
    const bo = await admin('POST', '/enrollments/2/reply', { channel: 'email', body: 'out' });
    assert.equal(bo.status, 200);
    await new Promise((r) => setTimeout(r, 300));
    await db.query('COMMIT');
    assert.equal((await ana).status, 502);
  } finally {
    db.release();
  }
  assert.deepEqual(
    email.sent.map((m) => m.body),
    ['out'],
  );
});

test('a reply that arrives while a teammate is sending stays in the inbox', async () => {
  await launch();
  await drain();
  await reply('How long is the call?');
  email.during = () => reply('And what does it pay?');
  await admin('POST', '/enrollments/1/reply', { channel: 'email', body: '15 minutes' });
  const inbox = (await admin('GET', '/inbox')).body;
  assert.deepEqual(
    inbox.map((m: { body: string }) => m.body),
    ['And what does it pay?'],
  );
  assert.equal((await row())?.last_intent, 'question');
});

test('teammates get one email per round, only for what they chose', async () => {
  await admin('PUT', '/notifications', {
    needs_reply: true,
    failures: true,
    connections: true,
    calls: true,
    daily_summary: false,
  });
  await pool.query('UPDATE users SET notifications = notifications || \'{"needs_reply":false}\' WHERE id = 2');
  await launch();
  await drain();
  await reply('How much?');
  await pool.query("UPDATE organization SET notified_at = now() - interval '6 minutes', summary_date = now()::date");
  const sent: [string, TeamMail][] = [];
  const send = async (to: string, mail: TeamMail) => {
    sent.push([to, mail]);
  };
  await notifyTeam(send);
  await notifyTeam(send);
  assert.deepEqual(
    sent.map(([to, { subject, items }]) => [to, subject, items]),
    [['admin@a.test', 'Ana Plays needs a reply', [{ title: 'Ana Plays', detail: 'How much?' }]]],
  );
});
