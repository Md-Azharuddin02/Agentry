import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { pool } from '../src/db/pool.js';
import { base, type Client, PASSWORD, plan, signIn, start, stop } from './helpers.js';

let admin: Client;
let member: Client;
before(async () => {
  await start();
  admin = await signIn();
  member = await signIn('member@a.test');
});
after(stop);

test('signing in, who am I, and signing out', async () => {
  const me = await admin('GET', '/auth/me');
  assert.deepEqual(me.body, {
    id: 1,
    email: 'admin@a.test',
    name: 'Priya',
    role: 'admin',
    organization: 'Your agency',
  });
  const session = await signIn(' ADMIN@a.test ');
  assert.equal((await session('POST', '/auth/logout')).status, 200);
  assert.equal((await session('GET', '/auth/me')).status, 401);
  assert.equal(
    (await pool.query('SELECT 1 FROM sessions WHERE length(token) <> 64')).rowCount,
    0,
    'only hashes stored',
  );
});

test('wrong passwords are refused, then limited', async () => {
  const attempt = () =>
    fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'nobody@a.test', password: 'guess' }),
    }).then((r) => r.status);
  const statuses = await Promise.all(Array.from({ length: 12 }, attempt));
  assert.equal(statuses.filter((s) => s === 401).length, 10);
  assert.equal(statuses.filter((s) => s === 429).length, 2);
});

test('an expired session is signed out', async () => {
  const session = await signIn('member@a.test');
  await pool.query("UPDATE sessions SET expires_at = now() - interval '1 second' WHERE user_id = 2");
  assert.equal((await session('GET', '/campaigns')).status, 401);
  member = await signIn('member@a.test');
});

test('members cannot manage the team or organization', async () => {
  const added = { name: 'X', email: 'x@a.test', password: PASSWORD, role: 'admin' };
  for (const [method, path, body] of [
    ['POST', '/users', added],
    ['PATCH', '/users/2', { role: 'admin' }],
    ['DELETE', '/users/1', undefined],
    ['PUT', '/users/1/password', { password: PASSWORD }],
    ['PATCH', '/organization', { name: 'Mine' }],
  ] as const)
    assert.equal((await member(method, path, body)).status, 403, `${method} ${path}`);
});

test('passwords: change your own, or set one for a teammate', async () => {
  await admin('POST', '/users', { name: 'Kim', email: 'kim@a.test', password: PASSWORD, role: 'member' });
  const here = await signIn('kim@a.test');
  const elsewhere = await signIn('kim@a.test');
  const change = (current: string, password: string) => here('PUT', '/auth/password', { current, password });
  assert.equal((await change('wrong one', 'brand new pass')).status, 400);
  assert.equal((await change(PASSWORD, 'short')).status, 400);
  assert.equal((await change(PASSWORD, 'brand new pass')).status, 200);
  const { status, body: kim } = await here('GET', '/auth/me');
  assert.equal(status, 200, 'still signed in here');
  assert.equal((await elsewhere('GET', '/auth/me')).status, 401, 'signed out elsewhere');
  assert.equal((await (await signIn('kim@a.test'))('GET', '/auth/me')).status, 401, 'the old password stops working');

  assert.equal((await admin('PUT', '/users/1/password', { password: PASSWORD })).status, 400, 'not your own');
  assert.equal((await admin('PUT', '/users/999/password', { password: PASSWORD })).status, 404);
  assert.equal((await admin('PUT', `/users/${kim.id}/password`, { password: PASSWORD })).status, 200);
  assert.equal((await here('GET', '/auth/me')).status, 401);
  const back = await signIn('kim@a.test');
  assert.equal((await back('GET', '/auth/me')).status, 200);
  for (let i = 0; i < 10; i++) await back('PUT', '/auth/password', { current: 'guess', password: PASSWORD });
  assert.equal((await back('PUT', '/auth/password', { current: PASSWORD, password: PASSWORD })).status, 429);
  await admin('DELETE', `/users/${kim.id}`);
});

test('team: add, change role, remove, and keep an admin', async () => {
  const input = { name: 'Alex', email: 'Alex@A.test', password: PASSWORD, role: 'member' };
  const { body: alex } = await admin('POST', '/users', input);
  assert.deepEqual(alex, { id: alex.id, name: 'Alex', email: 'alex@a.test', role: 'member' });
  assert.equal((await admin('POST', '/users', input)).body.error.message, 'That email already has an account');
  assert.equal((await admin('PATCH', `/users/${alex.id}`, { role: 'admin' })).body.role, 'admin');
  assert.equal((await admin('DELETE', '/users/1')).status, 400);

  const asAlex = await signIn('alex@a.test');
  const { body: campaign } = await asAlex('POST', '/campaigns', { name: 'By Alex' });
  assert.equal((await admin('DELETE', `/users/${alex.id}`)).status, 200);
  assert.equal((await asAlex('GET', '/auth/me')).status, 401);
  assert.equal((await admin('GET', `/campaigns/${campaign.id}`)).body.owner, null);
  assert.equal((await (await signIn('alex@a.test'))('GET', '/auth/me')).status, 401);
  assert.equal((await admin('POST', '/users', input)).status, 200, 'the email can be used again');
  await admin('DELETE', `/campaigns/${campaign.id}`);
});

test('organization and notification settings are saved and checked', async () => {
  assert.equal((await admin('PATCH', '/organization', { timezone: 'Mars/Base' })).status, 400);
  assert.deepEqual((await admin('PATCH', '/organization', { name: 'Northwind' })).body, {
    name: 'Northwind',
    timezone: 'UTC',
  });
  const next = { needs_reply: false, failures: true, connections: true, calls: true, daily_summary: true };
  assert.equal((await member('PUT', '/notifications', { ...next, failures: 'yes' })).status, 400);
  await member('PUT', '/notifications', next);
  assert.deepEqual((await member('GET', '/notifications')).body, next);
  assert.equal((await admin('GET', '/notifications')).body.needs_reply, true);
});

test('campaign, workflow, import and profile, end to end', async () => {
  assert.equal((await admin('POST', '/campaigns', { name: '  ' })).status, 400);
  assert.equal((await admin('POST', '/campaigns', { name: 'A', goal_link: 'javascript:alert(1)' })).status, 400);
  const { body: c } = await admin('POST', '/campaigns', { name: 'Starfall' });
  assert.equal(c.status, 'draft');
  assert.deepEqual(c.owner, { id: 1, name: 'Priya' });
  const at = `/campaigns/${c.id}`;

  assert.match((await admin('POST', `${at}/launch`)).body.error.message, /no published workflow/);
  assert.equal((await admin('PUT', `${at}/workflow`, { steps: [{ id: 'a', type: 'nonsense' }] })).status, 400);
  const unfinished = { steps: [{ id: 't', type: 'trigger' }] };
  assert.equal((await admin('PUT', `${at}/workflow`, unfinished)).body.has_changes, true);
  assert.match((await admin('POST', `${at}/workflow/publish`)).body.error.message, /Add at least one message/);
  await admin('PUT', `${at}/workflow`, plan);
  const published = (await admin('POST', `${at}/workflow/publish`)).body;
  assert.equal(published.has_changes, false);
  assert.deepEqual(published.channels.toSorted(), ['discord', 'email']);
  assert.match((await admin('POST', `${at}/launch`)).body.error.message, /not set up yet/);

  const rows = [
    { name: 'Ana Plays', email: 'Ana@x.test', discord: '@anaplays' },
    { name: 'Owl', discord: '123456789012345678' },
    { name: '', email: 'a@x.test' },
    { name: 'Nobody' },
    { name: 'Bad', email: 'not-an-email' },
    { name: 'Ana again', discord: 'ANAPLAYS', notes: 'Speedrunner' },
  ];
  const { body: result } = await admin('POST', `${at}/streamers`, { rows });
  assert.equal(result.added, 2);
  assert.equal(result.skipped.length, 4);
  // Known people keep what they have; only gaps are filled.
  const again = await admin('POST', `${at}/streamers`, {
    rows: [{ name: 'Renamed', email: 'owl@x.test', discord: '123456789012345678' }],
  });
  assert.deepEqual(again.body, { added: 0, skipped: ['Owl is already in this campaign'] });

  const { body: people } = await member('GET', '/streamers');
  assert.deepEqual(
    people.map((p: { name: string; email: string }) => [p.name, p.email]),
    [
      ['Ana Plays', 'ana@x.test'],
      ['Owl', 'owl@x.test'],
    ],
  );
  const ana = `/streamers/${people[0].id}`;
  assert.equal((await admin('GET', ana)).body.notes, 'Speedrunner');
  assert.equal((await admin('PATCH', ana, { email: 'owl@x.test' })).status, 409);
  assert.equal((await admin('PATCH', ana, { email: '', discord: '' })).status, 400);
  assert.equal((await member('POST', `${ana}/comments`, { body: 'Nice chat' })).body.author.name, 'Sam');
  assert.equal((await admin('GET', ana)).body.comments.length, 1);

  const { body: list } = await admin('GET', '/campaigns');
  assert.equal(list[0].total, 2);
  assert.equal(list[0].webhook_token, undefined, 'the list never shows webhook addresses');
  assert.equal((await admin('GET', `${at}/enrollments`)).body.length, 2);
  assert.equal((await admin('GET', '/workflows')).body.length, 1);
  await pool.query(
    `INSERT INTO messages (enrollment_id, streamer_id, channel, direction, status, body, created_at)
     SELECT e.id, e.streamer_id, 'email', x.direction, x.status, 'x', now() - x.ago FROM (SELECT * FROM enrollments ORDER BY id LIMIT 1) e,
       (VALUES ('out', 'sent', interval '0'), ('out', 'failed', interval '0'), ('in', 'sent', interval '0'), ('out', 'sent', interval '40 days'))
         x(direction, status, ago)`,
  );
  await pool.query(
    `UPDATE enrollments SET status = 'completed', goal_at = now() WHERE id = (SELECT min(id) FROM enrollments)`,
  );
  const { body: board } = await admin('GET', '/dashboard');
  assert.deepEqual(board.funnel, { contacted: 1, replied: 1, converted: 1 });
  assert.deepEqual([board.started, board.pending], [1, 0]);
  assert.equal(board.daily.length, 7, 'quiet days are included');
  const { day, ...today } = board.daily[6];
  assert.match(day, /^\d{4}-\d\d-\d\d$/);
  assert.deepEqual(today, { sent: 1, replies: 1, conversions: 1 }, 'today is last; failures do not count');
  const month = (await admin('GET', '/dashboard?days=30')).body.daily;
  assert.equal(month.length, 30);
  assert.equal(
    month.reduce((n: number, d: { sent: number }) => n + d.sent, 0),
    1,
    'older messages are left out',
  );
  assert.equal((await admin('GET', '/dashboard?days=9999')).body.daily.length, 7, 'only offered ranges are used');

  const mine = async (as: typeof admin) => [
    (await as('GET', '/dashboard?mine=1')).body,
    (await as('GET', '/inbox?mine=1')).body.length,
  ];
  const all = (await member('GET', '/dashboard')).body;
  assert.deepEqual(all, board, 'members can still see all work');
  assert.deepEqual(await mine(admin), [board, 1], 'the owner sees the campaign as their own work');
  const [none, noReplies] = await mine(member);
  assert.deepEqual(none.funnel, { contacted: 0, replied: 0, converted: 0 });
  assert.deepEqual([none.started, noReplies], [0, 0]);
  assert.deepEqual(none.daily[6], { day, sent: 0, replies: 0, conversions: 0 });
  await admin('PATCH', at, { owner_id: (await member('GET', '/auth/me')).body.id });
  assert.deepEqual(await mine(member), [board, 1], 'a handed-over campaign moves to its new owner');
  assert.equal((await mine(admin))[0].started, 0);

  assert.equal((await admin('POST', `${at}/draft`, { description: 'x' })).status, 503);
});

test('a 2,000-row import is quick', async () => {
  const { body: c } = await admin('POST', '/campaigns', { name: 'Big' });
  const rows = Array.from({ length: 2000 }, (_, i) => ({ name: `S${i}`, email: `s${i}@x.test` }));
  const began = Date.now();
  assert.equal((await admin('POST', `/campaigns/${c.id}/streamers`, { rows })).body.added, 2000);
  assert.ok(Date.now() - began < 2000);
});

test('ids that cannot exist are not found', async () => {
  for (const id of ['0', 'abc', '99999999999', '424242'])
    assert.equal((await admin('GET', `/campaigns/${id}`)).status, 404, id);
});

test('two people editing one workflow: the second is told, and nothing is overwritten', async () => {
  const { id } = (await admin('POST', '/campaigns', { name: 'Shared' })).body;
  const path = `/campaigns/${id}/workflow`;
  const mine = { steps: plan.steps.slice(0, 1) };
  const theirs = { steps: plan.steps.slice(0, 2) };
  const { edited_at } = (await admin('GET', path)).body;
  const first = await admin('PUT', path, { ...theirs, edited_at });
  assert.equal(first.status, 200);
  const second = await admin('PUT', path, { ...mine, edited_at });
  assert.deepEqual([second.status, second.body.error.code], [409, 'CONFLICT']);
  assert.deepEqual((await admin('GET', path)).body.draft, theirs);
  assert.equal((await admin('PUT', path, { ...theirs, edited_at })).status, 200, 'the same save sent twice is fine');
  const now = (await admin('GET', path)).body.edited_at;
  assert.equal((await admin('PUT', path, { ...mine, edited_at: now })).status, 200);
  assert.equal((await admin('PUT', path, theirs)).status, 200, 'without edited_at it replaces whatever is there');
  assert.equal((await admin('PUT', '/campaigns/99999/workflow', { ...mine, edited_at: null })).status, 404);
});
