import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { findProblems, openInEditor } from '@agentry/shared/workflow';
import type { Client } from './helpers.js';

// Settings are read on import, so these come first.
process.env.GEMINI_API_KEY = 'test-key';
process.env.AI_READ_REPLIES = 'true';
const { start, stop, signIn, plan, stubChannel } = await import('./helpers.js');
const { handleInbound } = await import('../src/engine/inbound.js');
const { tick } = await import('../src/engine/index.js');
const { one, pool } = await import('../src/db/pool.js');
const { RETRY_MS } = await import('../src/ai/gemini.js');
RETRY_MS.fill(0);

const realFetch = globalThis.fetch;
// biome-ignore lint/suspicious/noExplicitAny: the request body is only inspected here
let asked: { headers: Headers; body: any }[] = [];
let gemini: () => Response | Promise<Response>;
const says = (value: unknown, status = 'completed') => {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  gemini = () =>
    Response.json({
      status,
      steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text }] }],
    });
};
globalThis.fetch = async (url, init) => {
  if (!String(url).startsWith('https://generativelanguage.googleapis.com/')) return realFetch(url, init);
  asked.push({ headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
  return gemini();
};

let admin: Client;
before(async () => {
  await start();
  admin = await signIn();
});
after(stop);
beforeEach(async () => {
  asked = [];
  await pool.query('TRUNCATE campaigns, streamers RESTART IDENTITY CASCADE');
  await admin('POST', '/campaigns', { name: 'Spring', goal: 'Book a call', goal_link: 'https://cal.test/a' });
});

const DESCRIPTION = 'Message them on Discord, wait 2 days, then email.';
const draft = (description = DESCRIPTION) => admin('POST', '/campaigns/1/draft', { description });
const END = { interested: 'end', question: 'end', not_interested: 'end', no_reply: 'end', other: 'end' };
const steps = [
  { id: 's1', type: 'message', channel: 'discord', body: 'Hi {{first_name}}', next: 's2' },
  { id: 's2', type: 'wait', days: 2, next: 's3' },
  { id: 's3', type: 'message', channel: 'email', subject: 'Hello', body: 'Book: {{goal_link}}', next: 'end' },
];

test('a description becomes a publishable workflow, and nothing is saved', async () => {
  const saved = (await admin('GET', '/campaigns/1/workflow')).body.draft;
  says({ steps });
  const { status, body } = await draft();
  assert.equal(status, 200);
  assert.deepEqual(findProblems(openInEditor(body)), []);
  assert.deepEqual((await admin('GET', '/campaigns/1/workflow')).body.draft, saved);
  assert.equal(asked[0]?.headers.get('x-goog-api-key'), 'test-key');
  assert.equal(asked[0]?.body.store, false);
  assert.match(asked[0]?.body.input, /Book a call[\s\S]*wait 2 days/);
});

test('the AI is told what this campaign has, but not the link itself', async () => {
  await admin('PUT', '/campaigns/1/onboarding', {
    enabled: true,
    title: 'Welcome',
    intro: '',
    fields: [{ id: 'f1', type: 'text', label: 'Name', required: true }],
    agreement: { title: 'Contract', text: 'Terms' },
  });
  says({ steps });
  await draft();
  const { input } = asked[0]?.body ?? {};
  assert.match(input, /Campaign: Spring/);
  assert.match(input, /Your agency/);
  assert.match(input, /Booking or form link: added/);
  assert.match(input, /Onboarding page: on, with a form and an agreement to sign/);
  assert.doesNotMatch(input, /cal\.test/);
});

test('a weak draft goes back once with what is wrong, and the better one is used', async () => {
  const good = [
    { id: 's1', type: 'message', channel: 'discord', body: 'Hi {{first_name}}', next: 's2' },
    { id: 's2', type: 'wait', days: 2, next: 's3' },
    { id: 's3', type: 'branch', routes: { ...END, interested: 's4', no_reply: 's5' } },
    { id: 's4', type: 'message', channel: 'discord', body: 'Book: {{goal_link}}', next: 'end' },
    { id: 's5', type: 'message', channel: 'email', subject: 'Hello', body: 'Hi again', next: 'end' },
  ];
  const answers = [steps, good];
  const next = () => {
    says({ steps: answers.shift() });
    const answer = gemini;
    gemini = next;
    return answer();
  };
  gemini = next;
  assert.deepEqual((await draft()).body.steps, good);
  assert.equal(asked.length, 2);
  assert.match(asked[1]?.body.input, /s2: .*without reading their reply/);

  asked = [];
  let first = true;
  gemini = () => {
    if (!first) return new Response('{}', { status: 429 });
    first = false;
    return Response.json({
      status: 'completed',
      steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify({ steps }) }] }],
    });
  };
  assert.deepEqual((await draft()).body.steps, steps, 'the first draft is better than none');
  assert.equal(asked.length, 2);
});

test('answers that are not a workflow, limits and outages get a plain message', async () => {
  for (const bad of ['not json', { steps: [] }, { steps: [{ id: 's1', type: 'dance' }] }]) {
    says(bad);
    assert.equal((await draft()).status, 422);
  }
  says({ steps }, 'incomplete');
  assert.equal((await draft()).status, 422);
  for (const [answer, status] of [
    [429, 429],
    [401, 503],
    [500, 503],
  ] as const) {
    gemini = () => new Response('{}', { status: answer });
    assert.equal((await draft()).status, status);
  }
  gemini = () => Promise.reject(new TypeError('fetch failed'));
  assert.equal((await draft()).status, 503);

  let busy = 2;
  gemini = () => {
    if (busy-- > 0) return new Response('{}', { status: 503 });
    says({ steps });
    return gemini();
  };
  assert.equal((await draft()).status, 200, 'a busy moment is waited out');

  asked = [];
  assert.equal((await draft('short')).status, 400);
  assert.equal((await admin('POST', '/campaigns/9/draft', { description: DESCRIPTION })).status, 404);
  assert.equal(asked.length, 0);
});

test('only unclear replies go to the AI, and a person takes over when it fails', async () => {
  stubChannel('email');
  stubChannel('discord');
  await admin('PUT', '/campaigns/1/workflow', plan);
  await admin('POST', '/campaigns/1/workflow/publish');
  await admin('POST', '/campaigns/1/streamers', {
    rows: ['a', 'b', 'c'].map((x) => ({ name: x, email: `${x}@x.test`, discord: `${x}plays` })),
  });
  assert.equal((await admin('POST', '/campaigns/1/launch')).status, 200);
  while ((await tick()) > 0);
  const reply = async (who: string, body: string) => {
    await handleInbound({ channel: 'email', email: `${who}@x.test`, externalId: `${who}-${body}`, body });
    return one<{ status: string; last_intent: string; summary: string }>(
      `SELECT e.status, e.last_intent, m.summary FROM enrollments e JOIN streamers s ON s.id = e.streamer_id
       JOIN messages m ON m.enrollment_id = e.id AND m.direction = 'in' WHERE s.email = $1 ORDER BY m.id DESC LIMIT 1`,
      [`${who}@x.test`],
    );
  };

  assert.equal((await reply('a', 'no thanks'))?.status, 'stopped');
  assert.equal(asked.length, 0, 'plain answers never leave the server');

  says({ intent: 'interested', summary: 'Keen to join.' });
  const keen = await reply('b', 'Mate this is right up my street');
  assert.deepEqual(keen, { status: 'active', last_intent: 'interested', summary: 'Keen to join.' });
  assert.equal(asked[0]?.body.input, 'Mate this is right up my street');

  says({ intent: 'delete_everything', summary: 'x' });
  assert.equal((await reply('c', 'Hmm, tell me more'))?.status, 'needs_human');
  gemini = () => new Response('{}', { status: 500 });
  assert.equal((await reply('c', 'Still there'))?.summary, 'Still there');
});

test('the settings page shows what the AI does', async () => {
  assert.deepEqual((await admin('GET', '/status')).body.ai, { enabled: true, reads_replies: true });
});
