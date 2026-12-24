import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import type { OnboardingSetup, Sequence } from '@agentry/shared';
import { CONSENT, setupProblems } from '@agentry/shared/onboarding';
import { env } from '../src/config/env.js';
import { many, one, pool } from '../src/db/pool.js';
import { tick } from '../src/engine/index.js';
import { reachGoal } from '../src/engine/progress.js';
import { base, type Client, type Reply, signIn, start, stop, stubChannel } from './helpers.js';

let admin: Client;
let email: ReturnType<typeof stubChannel>;
let cookie = '';
before(async () => {
  await start();
  admin = await signIn('member@a.test');
  const r = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'member@a.test', password: 'correct horse' }),
  });
  cookie = r.headers.get('set-cookie')?.split(';')[0] ?? '';
});
after(stop);
beforeEach(async () => {
  await pool.query('TRUNCATE campaigns, streamers RESTART IDENTITY CASCADE');
  env.FILES_LIMIT_MB = 500;
  email = stubChannel('email');
});

const agreement = { title: 'Talent agreement', text: 'You stream.\nWe pay €10.' };
const setup: OnboardingSetup = {
  enabled: true,
  title: 'Welcome',
  intro: '',
  fields: [{ id: 'name', type: 'text', label: 'Name', required: true }],
  documents: [
    { id: 'd1', label: 'Photo ID', required: true },
    { id: 'd2', label: 'Tax form', required: false },
  ],
  agreement,
};
const pdf = (text = 'one') => Buffer.from(`%PDF-1.7 ${text}`);
const png = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.from('x')]);
/** Link → wait → documents? No: remind. Yes: thanks. */
const chase: Sequence = {
  steps: [
    { id: 't', type: 'trigger', next: 'm1' },
    { id: 'm1', type: 'message', channel: 'email', subject: 's', body: '{{onboarding_link}}', next: 'w1' },
    { id: 'w1', type: 'wait', days: 2, next: 'docs' },
    { id: 'docs', type: 'condition', check: 'documents_done', yes: 'm3', no: 'm2' },
    { id: 'm2', type: 'message', channel: 'email', subject: 's', body: 'Please send them', next: 'end' },
    { id: 'm3', type: 'message', channel: 'email', subject: 's', body: 'All set', next: 'end' },
    { id: 'end', type: 'stop' },
  ],
};

const visitor = async (method: string, path: string, body?: unknown, headers = {}): Promise<Reply> => {
  const r = await fetch(`${base}/api/portal/${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
};
const upload = async (token: string, file: Buffer, name = 'id.pdf', field = 'd1'): Promise<Reply> => {
  const r = await fetch(`${base}/api/portal/${token}/documents/${field}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(name) },
    body: new Uint8Array(file),
  });
  return { status: r.status, body: await r.json() };
};
const download = (path: string, headers: Record<string, string> = { cookie }) =>
  fetch(`${base}/api${path}`, { headers });
async function campaign(onboarding: OnboardingSetup = setup, sequence?: Sequence): Promise<number> {
  const { id } = (await admin('POST', '/campaigns', { name: 'Winter' })).body;
  assert.equal((await admin('PUT', `/campaigns/${id}/onboarding`, onboarding)).status, 200);
  await admin('POST', `/campaigns/${id}/streamers`, {
    rows: ['Ana Plays', 'Ben Live'].map((name) => ({ name, email: `${name.slice(0, 3)}@x.test` })),
  });
  if (sequence) {
    await admin('PUT', `/campaigns/${id}/workflow`, sequence);
    assert.equal((await admin('POST', `/campaigns/${id}/workflow/publish`)).status, 200);
    assert.equal((await admin('POST', `/campaigns/${id}/launch`)).status, 200);
  }
  return id;
}
const invite = async (id = 1): Promise<string> =>
  (await admin('POST', `/enrollments/${id}/onboarding/link`)).body.link.split('/').pop();
const sendForm = (token: string) => visitor('POST', `${token}/form`, { answers: { name: 'Ana' } });
const detail = async (id = 1) => (await admin('GET', `/enrollments/${id}/onboarding`)).body;
const sign = async (token: string, more: object = {}, headers = {}) => {
  const { version } = (await visitor('GET', token)).body.agreement;
  return visitor('POST', `${token}/agreement`, { version, name: 'Ana María', agreed: true, ...more }, headers);
};
const enrollment = () => one<{ status: string; step_id: string }>('SELECT * FROM enrollments WHERE id = 1');
const drain = async () => {
  while ((await tick()) > 0);
};

test('setup: documents and an agreement are checked and saved', async () => {
  const id = await campaign();
  assert.deepEqual((await admin('GET', `/campaigns/${id}/onboarding`)).body, setup);
  const [required, optional] = setup.documents ?? [];
  for (const bad of [
    { documents: [optional] },
    { documents: [required, required] },
    { documents: [{ id: 'a', label: ' ', required: true }] },
    { documents: Array.from({ length: 11 }, (_, i) => ({ id: `d${i}`, label: 'x', required: true })) },
    { agreement: { title: '', text: 'x' } },
    { agreement: { title: 'x', text: ' ' } },
    { agreement: { title: 'x', text: 'x'.repeat(50_001) } },
  ])
    assert.equal((await admin('PUT', `/campaigns/${id}/onboarding`, { ...setup, ...bad })).status, 400);
  assert.deepEqual(setupProblems({ enabled: true, title: 'x', intro: '', fields: [], agreement }), []);
});

test('the whole way: each part moves the status on, and the last one stops the reminders', async () => {
  await campaign(setup, chase);
  await drain();
  const token = email.sent[0]?.body.match(/welcome\/([\w-]+)/)?.[1] ?? '';
  assert.equal((await detail()).status, 'pending');
  const stepBefore = (await enrollment())?.step_id;
  await sendForm(token);
  assert.equal((await detail()).status, 'documents_pending');
  assert.equal((await upload(token, pdf())).status, 200);
  assert.equal((await detail()).status, 'documents_pending', 'still to sign');
  assert.equal((await enrollment())?.step_id, stepBefore, 'half done: they stay where they were');
  assert.equal((await sign(token)).status, 200);
  assert.equal((await detail()).status, 'completed');
  await drain();
  const toAna = email.sent.filter((m) => m.to.email === 'ana@x.test').map((m) => m.body);
  assert.deepEqual(toAna.slice(1), ['All set'], 'thanked, never reminded');
  assert.equal((await enrollment())?.status, 'completed');
});

test('a file: what it is comes from its contents, and only the team can download it', async () => {
  await campaign();
  const token = await invite();
  for (const bad of [Buffer.from('<html>'), Buffer.from('MZ program'), Buffer.alloc(0)])
    assert.equal((await upload(token, bad, 'id.pdf')).status, 400);
  assert.equal((await upload(token, pdf(), 'id.pdf', 'nope')).status, 404);
  assert.equal((await upload(token, png, '../../Zoë\u202Egpj.exe')).status, 200);
  const [doc] = (await detail()).documents;
  assert.match(doc.name, /^[^/\\\u202E]*Zoë gpj\.exe\.png$/);
  assert.equal(doc.size, png.length);

  const file = await download(`/documents/${doc.id}`);
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), png);
  assert.equal(file.headers.get('content-type'), 'image/png');
  assert.match(file.headers.get('content-disposition') ?? '', /^attachment/);
  assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(file.headers.get('cache-control'), 'private, no-store');
  assert.equal((await download(`/documents/${doc.id}`, {})).status, 401);
  assert.equal((await download('/enrollments/1/onboarding/agreement', {})).status, 401);
  const page = JSON.stringify((await visitor('GET', token)).body);
  assert.doesNotMatch(page, /Zoë/, 'the page never shows what was sent');
});

test('each document is sent once, also when sent twice at the same moment', async () => {
  await campaign();
  const token = await invite();
  const both = await Promise.all([upload(token, pdf()), upload(token, pdf())]);
  assert.deepEqual(
    both.map((r) => r.status),
    [200, 200],
  );
  assert.equal((await upload(token, pdf('two'))).status, 409);
  assert.equal((await detail()).documents.length, 1);
  assert.equal((await many("SELECT 1 FROM events WHERE text LIKE 'Document sent%'")).length, 1);
  assert.deepEqual((await detail(2)).documents, [], "Ben has none of Ana's");

  const [{ id }] = (await detail()).documents;
  assert.equal((await admin('DELETE', `/documents/${id}`)).status, 200);
  assert.equal((await admin('DELETE', `/documents/${id}`)).status, 404);
  assert.equal((await upload(token, pdf('two'))).status, 200, 'after the team removed it');
});

test('size limits: per file, and in total when files arrive together', async () => {
  await campaign();
  const [ana, ben] = [await invite(1), await invite(2)];
  const big = (mb: number) => Buffer.concat([pdf(), Buffer.alloc(mb * 1024 * 1024)]);
  assert.equal((await upload(ana, big(10))).status, 400, 'just over 10 MB');
  env.FILES_LIMIT_MB = 2;
  const results = await Promise.all([upload(ana, big(1)), upload(ben, big(1))]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const { files } = (await admin('GET', '/status')).body;
  assert.equal(files.limit, 2 * 1024 * 1024);
  assert.ok(files.used > 1024 * 1024 && files.used < files.limit);
});

test('signing: only the text they read, with a name and a tick, and once', async () => {
  const id = await campaign();
  const token = await invite();
  const read = (await visitor('GET', token)).body.agreement;
  assert.deepEqual([read.title, read.text, read.signed], [agreement.title, agreement.text, null]);
  for (const bad of [
    { agreed: false },
    { agreed: undefined },
    { name: ' ' },
    { name: '12345' },
    { version: undefined },
  ])
    assert.equal((await sign(token, bad)).status, 400);

  const changed = { ...agreement, text: 'You stream.\nWe pay €5.' };
  await admin('PUT', `/campaigns/${id}/onboarding`, { ...setup, agreement: changed });
  assert.equal((await sign(token, { version: read.version })).status, 409, 'the text changed under them');
  assert.equal((await detail()).signature, null);

  const headers = { 'x-visitor-ip': '203.0.113.7', 'user-agent': 'Phone' };
  const both = await Promise.all([sign(token, {}, headers), sign(token, {}, headers)]);
  assert.deepEqual(
    both.map((r) => r.status),
    [200, 200],
  );
  assert.equal((await sign(token, { name: 'Someone Else' })).status, 409);
  assert.equal((await many("SELECT 1 FROM events WHERE text = 'Agreement signed by Ana María'")).length, 1);

  // What was signed stays, whatever the team changes later.
  await admin('PUT', `/campaigns/${id}/onboarding`, { ...setup, agreement: { title: 'New', text: 'New' } });
  const { signature } = await detail();
  assert.deepEqual(
    [signature.title, signature.name, signature.ip, signature.browser],
    [agreement.title, 'Ana María', '203.0.113.7', 'Phone'],
  );
  const kept = (await visitor('GET', token)).body.agreement;
  assert.deepEqual([kept.text, kept.signed.name], [changed.text, 'Ana María']);

  const team = await (await download('/enrollments/1/onboarding/agreement')).text();
  for (const part of [
    changed.text,
    CONSENT,
    'Ana María',
    new Date(signature.signed_at).toISOString().slice(0, 10),
    '203.0.113.7',
    'Phone',
  ])
    assert.ok(team.includes(part), part);
  const own = await fetch(`${base}/api/portal/${token}/agreement`);
  assert.match(own.headers.get('content-disposition') ?? '', /attachment.*\.txt/);
  const copy = await own.text();
  assert.ok(copy.includes(changed.text) && !copy.includes('203.0.113.7'));
});

test('a turned-off link can no longer send, sign or read', async () => {
  await campaign();
  const token = await invite();
  const { version } = (await visitor('GET', token)).body.agreement;
  await admin('DELETE', '/enrollments/1/onboarding/link');
  assert.equal((await upload(token, pdf())).status, 404);
  assert.equal((await visitor('POST', `${token}/agreement`, { version, name: 'Ana', agreed: true })).status, 404);
  assert.equal((await visitor('GET', `${token}/agreement`)).status, 404);
  assert.equal((await many('SELECT 1 FROM documents UNION ALL SELECT 1 FROM signatures')).length, 0);
});

test('campaigns without documents finish as before, and older setups still work', async () => {
  const { documents: _d, agreement: _a, ...plain } = setup;
  await campaign(plain);
  const token = await invite();
  const page = (await visitor('GET', token)).body;
  assert.deepEqual([page.documents, page.agreement], [[], null]);
  assert.equal((await visitor('POST', `${token}/agreement`, { version: 'x', name: 'Ana', agreed: true })).status, 409);
  await sendForm(token);
  assert.equal((await detail()).status, 'completed');
});

const goals = async () => (await many("SELECT 1 FROM events WHERE text LIKE 'Goal reached%'")).length;

test('dropping the last thing someone still had to do finishes them, and nobody else', async () => {
  const id = await campaign(setup, chase);
  await drain();
  const token = await invite(1);
  await sendForm(token);
  await upload(token, pdf());
  assert.equal((await enrollment())?.status, 'active', 'still to sign');

  const { agreement: _dropped, ...easier } = setup;
  assert.equal((await admin('PUT', `/campaigns/${id}/onboarding`, easier)).status, 200);
  assert.equal((await enrollment())?.status, 'completed');
  assert.equal(await goals(), 1, 'Ben has sent nothing');

  await admin('PUT', `/campaigns/${id}/onboarding`, easier);
  assert.equal(await goals(), 1, 'saving again changes nothing');
});

test('dropping a part leaves people the team stopped alone', async () => {
  const id = await campaign();
  const token = await invite();
  await sendForm(token);
  await upload(token, pdf());
  assert.equal((await admin('POST', '/enrollments/1/stop')).status, 200);
  const { agreement: _dropped, ...easier } = setup;
  await admin('PUT', `/campaigns/${id}/onboarding`, easier);
  assert.equal((await enrollment())?.status, 'stopped');
});

test('the last step sent several times at once reaches the goal once', async () => {
  await campaign();
  const token = await invite();
  await sendForm(token);
  await upload(token, pdf());
  const all = await Promise.all(Array.from({ length: 6 }, () => sign(token)));
  assert.deepEqual([...new Set(all.map((r) => r.status))], [200]);
  assert.equal(await goals(), 1);
});

/** Six at once, all past reading the row before any of them may change it. */
async function reachGoalTogether() {
  const lock = await pool.connect();
  await lock.query('BEGIN');
  await lock.query('SELECT 1 FROM enrollments WHERE id = 1 FOR UPDATE');
  const all = Promise.all(Array.from({ length: 6 }, () => reachGoal(1, 'Goal reached: test')));
  const waiting = () =>
    many("SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'");
  while ((await waiting()).length < 6) await new Promise((r) => setTimeout(r, 5));
  await lock.query('COMMIT');
  lock.release();
  await all;
}

test('a booking tool and the onboarding page finishing someone together count once', async () => {
  await campaign();
  await reachGoalTogether();
  assert.equal(await goals(), 1);

  // And with a step still to run: reaching the goal moves them to it once.
  await pool.query('TRUNCATE campaigns, streamers RESTART IDENTITY CASCADE');
  const checkGoal = chase.steps.map((s) => (s.id === 'docs' ? { ...s, type: 'check_goal' as const } : s));
  await campaign(setup, { steps: checkGoal } as Sequence);
  await drain();
  await reachGoalTogether();
  assert.equal(await goals(), 1);
  assert.equal((await enrollment())?.step_id, 'docs');
});

test('characters the database cannot store are dropped, not an error', async () => {
  await campaign();
  const token = await invite();
  assert.equal((await visitor('POST', `${token}/form`, { answers: { name: 'Ana \ud83d' } })).status, 200);
  assert.equal((await sign(token, { name: 'Ana\0 María' })).status, 200);
  assert.equal((await detail()).signature.name, 'Ana María');
});
