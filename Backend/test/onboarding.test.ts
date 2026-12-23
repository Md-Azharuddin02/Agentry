import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import type { OnboardingSetup, Sequence, Step } from '@agentry/shared';
import { checkAnswers, setupProblems, starterSetup } from '@agentry/shared/onboarding';
import { streamerHtml } from '../src/channels/template.js';
import { many, one, pool } from '../src/db/pool.js';
import { tick } from '../src/engine/index.js';
import { base, type Client, type Reply, signIn, start, stop, stubChannel } from './helpers.js';

let admin: Client;
let member: Client;
let email: ReturnType<typeof stubChannel>;
before(async () => {
  await start();
  admin = await signIn();
  member = await signIn('member@a.test');
});
after(stop);
beforeEach(async () => {
  await pool.query('TRUNCATE campaigns, streamers RESTART IDENTITY CASCADE');
  email = stubChannel('email');
});

const setup: OnboardingSetup = {
  enabled: true,
  title: 'Welcome',
  intro: 'Hello',
  fields: [
    { id: 'name', type: 'text', label: 'Name', required: true },
    { id: 'viewers', type: 'number', label: 'Viewers', required: true },
    { id: 'days', type: 'choices', label: 'Days', required: false, options: ['Mon', 'Tue'] },
  ],
};
const answers = { name: ' Ana ', viewers: '1,200', days: ['Tue', 'Mon'] };
const mail = (id: string, body: string, next: string): Step => ({
  id,
  type: 'message',
  channel: 'email',
  subject: 's',
  body,
  next,
});
/** Link → wait → submitted? Yes: thanks. No: reminder with the link. */
const chase: Sequence = {
  steps: [
    { id: 't', type: 'trigger', next: 's1' },
    mail('s1', 'Start: {{onboarding_link}}', 's2'),
    { id: 's2', type: 'wait', days: 2, next: 's3' },
    { id: 's3', type: 'condition', check: 'form_submitted', yes: 's4', no: 's5' },
    mail('s4', 'Thanks!', 'end'),
    mail('s5', 'Reminder: {{onboarding_link}}', 'end'),
    { id: 'end', type: 'stop' },
  ],
};

/** Without a session, like a streamer. */
const visitor = async (method: string, path: string, body?: unknown): Promise<Reply & { cache: string | null }> => {
  const r = await fetch(`${base}/api/portal/${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, body: await r.json(), cache: r.headers.get('cache-control') };
};
const drain = async () => {
  while ((await tick()) > 0);
};
const wake = () => pool.query("UPDATE enrollments SET next_run_at = now() WHERE status = 'active'");
const enrollment = (id = 1) =>
  one<{ status: string; step_id: string; goal_at: Date | null }>('SELECT * FROM enrollments WHERE id = $1', [id]);
const tokenIn = (text = '') => text.match(/\/welcome\/([\w-]+)/)?.[1] ?? 'none';

async function campaign(sequence?: Sequence, onboarding: OnboardingSetup | null = setup): Promise<number> {
  const { id } = (await admin('POST', '/campaigns', { name: 'Secret name' })).body;
  if (onboarding) assert.equal((await admin('PUT', `/campaigns/${id}/onboarding`, onboarding)).status, 200);
  const rows = ['Ana Plays', 'Ben Live'].map((name) => ({ name, email: `${name.slice(0, 3)}@x.test` }));
  await admin('POST', `/campaigns/${id}/streamers`, { rows });
  if (sequence) {
    await admin('PUT', `/campaigns/${id}/workflow`, sequence);
    assert.equal((await admin('POST', `/campaigns/${id}/workflow/publish`)).status, 200);
  }
  return id;
}
const invite = async (id = 1): Promise<string> =>
  tokenIn((await member('POST', `/enrollments/${id}/onboarding/link`)).body.link);

test('setup: a starter form, saved per campaign, checked, and for the team only', async () => {
  const id = await campaign(undefined, null);
  assert.deepEqual((await member('GET', `/campaigns/${id}/onboarding`)).body, starterSetup);
  assert.deepEqual(setupProblems(starterSetup), []);
  assert.deepEqual((await member('GET', '/onboardings')).body, [], 'off until turned on');
  assert.equal((await member('POST', '/enrollments/1/onboarding/link')).status, 404);

  assert.deepEqual((await member('PUT', `/campaigns/${id}/onboarding`, setup)).body, setup);
  for (const bad of [
    { ...setup, title: ' ' },
    { ...setup, fields: [] },
    { ...setup, fields: [{ id: 'a', type: 'secret', label: 'A', required: true }] },
    { ...setup, fields: [{ id: 'a', type: 'choice', label: 'A', required: true, options: ['one'] }] },
    { ...setup, fields: [setup.fields[0], setup.fields[0]] },
  ])
    assert.equal((await member('PUT', `/campaigns/${id}/onboarding`, bad)).status, 400);
  assert.equal((await member('PUT', '/campaigns/999/onboarding', setup)).status, 404);

  for (const path of ['/onboardings', '/enrollments/1/onboarding', `/campaigns/${id}/onboarding`])
    assert.equal((await fetch(`${base}/api${path}`)).status, 401, path);
});

test('a link opens one page, without an account, and gives nothing private away', async () => {
  await campaign();
  const [ana, ben] = [await invite(1), await invite(2)];
  assert.notEqual(ana, ben);
  assert.equal(ana.length, 32, '192 random bits');
  const page = await visitor('GET', ana);
  assert.equal(page.cache, 'no-store');
  assert.deepEqual(page.body, {
    organization: 'Your agency',
    first_name: 'Ana',
    title: 'Welcome',
    intro: 'Hello',
    fields: setup.fields,
    submitted_at: null,
    call: null,
    documents: [],
    agreement: null,
  });
  await visitor('POST', `${ana}/form`, { answers });
  const done = JSON.stringify((await visitor('GET', ana)).body);
  assert.doesNotMatch(done, /1200|x\.test|Secret name/);
  assert.equal((await visitor('GET', ben)).body.submitted_at, null, 'Ana never touches Ben');
  assert.equal((await member('GET', '/enrollments/2/onboarding')).body.answers, null);
});

test('guessed, expired, replaced and turned-off links all fail the same way', async () => {
  const id = await campaign();
  const guess = await visitor('GET', 'A'.repeat(32));
  assert.equal(guess.status, 404);
  const refused = async (token: string, why: string) => {
    for (const r of [await visitor('GET', token), await visitor('POST', `${token}/form`, { answers })])
      assert.deepEqual([r.status, r.body], [404, guess.body], why);
  };
  await refused('1', 'an enrollment id is not a key');
  await refused("' OR 1=1 --".replaceAll(' ', '%20'), 'injection');

  const first = await invite();
  const second = await invite();
  await refused(first, 'replaced');
  assert.equal((await visitor('GET', second)).status, 200);

  await pool.query("UPDATE onboardings SET expires_at = now() - interval '1 second'");
  await refused(second, 'expired');

  const third = await invite();
  assert.equal((await member('DELETE', '/enrollments/1/onboarding/link')).status, 200);
  assert.equal((await member('DELETE', '/enrollments/1/onboarding/link')).status, 200, 'twice is fine');
  await refused(third, 'turned off');
  assert.equal((await member('GET', '/enrollments/1/onboarding')).body.link, null);

  const fourth = await invite();
  await admin('PUT', `/campaigns/${id}/onboarding`, { ...setup, enabled: false });
  await refused(fourth, 'onboarding off');
  assert.equal(await one('SELECT 1 FROM onboardings WHERE form_at IS NOT NULL'), undefined, 'nothing got in');
});

test('answers are checked on the server, question by question', async () => {
  await campaign();
  const token = await invite();
  const { status, body } = await visitor('POST', `${token}/form`, {
    answers: { viewers: 'many', days: ['Mon', 'Someday'] },
  });
  assert.equal(status, 400);
  assert.deepEqual(Object.keys(body.error.details.fields), ['name', 'viewers', 'days']);
  for (const bad of [undefined, {}, { answers: 'x' }, { answers: null }])
    assert.equal((await visitor('POST', `${token}/form`, bad)).status, 400);
  assert.equal((await enrollment())?.status, 'active');
});

test('each kind of question accepts real answers and refuses the rest', () => {
  const check = (type: OnboardingSetup['fields'][number]['type'], value: unknown) =>
    checkAnswers([{ id: 'a', type, label: 'A', required: true, options: ['x', 'y'] }], { a: value });
  const good = {
    text: 'hi\0',
    long_text: 'a\nb',
    email: 'a@b.co',
    phone: '+44 (0)20 7946-0958',
    link: 'https://twitch.tv/ana',
    number: '50,000',
    date: '2026-02-28',
    choice: 'y',
    choices: ['y', 'x', 'x'],
  };
  const bad = {
    text: 'a'.repeat(301),
    long_text: ['a'],
    email: 'a@b',
    phone: '12',
    link: 'javascript:alert(1)',
    number: '-5',
    date: '2026-02-30',
    choice: 'z',
    choices: 'x',
  };
  for (const [type, value] of Object.entries(good) as [keyof typeof good, unknown][])
    assert.deepEqual(check(type, value).errors, {}, type);
  for (const [type, value] of Object.entries(bad) as [keyof typeof bad, unknown][])
    assert.ok(check(type, value).errors.a, type);
  assert.deepEqual(check('link', 'twitch.tv/ana').answers, { a: 'https://twitch.tv/ana' });
  assert.ok(check('link', 'my channel').errors.a);
  assert.deepEqual(check('number', good.number).answers, { a: '50000' });
  assert.deepEqual(check('choices', good.choices).answers, { a: ['x', 'y'] });
  assert.deepEqual(check('text', good.text).answers, { a: 'hi' });
  assert.deepEqual(checkAnswers([], { __proto__: 'x', extra: 'y' }).answers, {}, 'only what was asked');
});

test('a form counts once: a double click is fine, different answers are refused', async () => {
  await campaign();
  const token = await invite();
  const send = (extra = {}) => visitor('POST', `${token}/form`, { answers: { ...answers, ...extra } });
  const same = await Promise.all([send(), send(), send()]);
  assert.deepEqual(
    same.map((r) => r.status),
    [200, 200, 200],
  );
  assert.equal((await send({ name: 'Someone else' })).status, 409);

  // Later changes to the form don't change what was asked and answered.
  await admin('PUT', '/campaigns/1/onboarding', { ...setup, fields: [{ ...setup.fields[0], label: 'Reworded' }] });
  const { body } = await member('GET', '/enrollments/1/onboarding');
  assert.equal(body.status, 'completed');
  assert.deepEqual(body.answers, [
    { id: 'name', label: 'Name', type: 'text', value: 'Ana' },
    { id: 'viewers', label: 'Viewers', type: 'number', value: '1200' },
    { id: 'days', label: 'Days', type: 'choices', value: ['Mon', 'Tue'] },
  ]);
  const texts = (await many<{ text: string }>('SELECT text FROM events WHERE enrollment_id = 1')).map((e) => e.text);
  assert.equal(texts.filter((t) => t === 'Onboarding form submitted').length, 1);
  assert.equal(texts.filter((t) => t.startsWith('Goal reached')).length, 1);
});

test('the workflow sends the link, and submitting stops the reminder', async () => {
  const id = await campaign(chase);
  assert.equal((await admin('POST', `/campaigns/${id}/launch`)).status, 200);
  await drain();
  const [ana, ben] = email.sent.map((m) => tokenIn(m.body));
  assert.equal((await visitor('GET', ana ?? '')).body.first_name, 'Ana');
  assert.equal((await visitor('POST', `${ana}/form`, { answers })).status, 200);
  await drain();
  assert.equal(email.sent.at(-1)?.body, 'Thanks!', 'straight away, not after the wait');
  assert.equal((await enrollment(1))?.status, 'completed');

  await pool.query("UPDATE onboardings SET expires_at = now() + interval '1 day'");
  await wake();
  await drain();
  assert.equal(email.sent.length, 4);
  const reminder = email.sent.at(-1);
  assert.equal(reminder?.to.name, 'Ben Live', 'only Ben is reminded');
  assert.equal(tokenIn(reminder?.body), ben, 'with the same link');
  const left = await one<{ days: number }>(
    'SELECT extract(day FROM expires_at - now())::int AS days FROM onboardings WHERE enrollment_id = 2',
  );
  assert.equal(left?.days, 29, 'good for another 30 days');
});

test('without a step that asks, submitting completes the streamer and nothing more is sent', async () => {
  const id = await campaign({
    steps: [
      { id: 't', type: 'trigger', next: 's1' },
      mail('s1', '{{ onboarding_link }}', 's2'),
      { id: 's2', type: 'wait', days: 1, next: 's3' },
      mail('s3', 'Still there?', 'end'),
      { id: 'end', type: 'stop' },
    ],
  });
  await admin('POST', `/campaigns/${id}/launch`);
  await drain();
  await visitor('POST', `${tokenIn(email.sent[0]?.body)}/form`, { answers });
  assert.equal((await enrollment(1))?.status, 'completed');
  await wake();
  await drain();
  assert.deepEqual(
    email.sent.filter((m) => m.body === 'Still there?').map((m) => m.to.name),
    ['Ben Live'],
  );
});

test('a link that cannot work is never sent', async () => {
  const id = await campaign(chase, { ...setup, enabled: false });
  const refused = await admin('POST', `/campaigns/${id}/launch`);
  assert.equal(refused.status, 400);
  assert.match(refused.body.error.message, /onboarding is turned off/);

  await admin('PUT', `/campaigns/${id}/onboarding`, setup);
  await invite(1);
  await member('DELETE', '/enrollments/1/onboarding/link');
  await admin('POST', `/campaigns/${id}/launch`);
  await admin('PUT', `/campaigns/${id}/onboarding`, { ...setup, enabled: true });
  await drain();
  assert.equal((await enrollment(1))?.status, 'needs_human', 'a teammate turned this one off');
  assert.deepEqual(
    email.sent.map((m) => m.to.name),
    ['Ben Live'],
  );
});

test('the overview and the profile show where everyone is', async () => {
  const id = await campaign();
  const done = await invite(1);
  await visitor('POST', `${done}/form`, { answers });
  const { body } = await member('GET', '/onboardings');
  assert.deepEqual(
    body.map((r: { streamer: { name: string }; status: string }) => [r.streamer.name, r.status]),
    [
      ['Ana Plays', 'completed'],
      ['Ben Live', 'not_invited'],
    ],
  );
  await invite(2);
  assert.equal((await member('GET', '/streamers/2')).body.participations[0].onboarding, 'pending');
  await admin('PUT', `/campaigns/${id}/onboarding`, { ...setup, enabled: false });
  assert.equal((await member('GET', '/streamers/2')).body.participations[0].onboarding, null);
  assert.equal((await member('GET', '/onboardings')).body.length, 1, 'answers stay visible');
  await admin('DELETE', `/campaigns/${id}`);
  assert.equal(await one('SELECT 1 FROM onboardings'), undefined, 'answers go with the campaign');
});

test('the email button names the page, whatever the token spells', () => {
  const html = streamerHtml({ agency: 'A', subject: 's', body: 'Hi\n\nhttps://a.test/welcome/xxbookxxformxx' });
  assert.match(html, />Start onboarding</);
});
