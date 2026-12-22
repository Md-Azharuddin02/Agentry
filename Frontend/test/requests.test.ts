import assert from 'node:assert/strict';
import { test } from 'node:test';

Object.assign(globalThis, { __SAMPLE_DATA__: false, window: new EventTarget() });
const { clear, forget, load, stateOf, watch } = await import('../src/lib/requests.ts');

/** Every request waits here until the test answers it. */
let calls: { url: string; signal: AbortSignal; answer: (body: unknown, status?: number) => void }[] = [];
globalThis.fetch = ((url: string, init: RequestInit) =>
  new Promise((resolve) => {
    calls.push({
      url,
      signal: init.signal as AbortSignal,
      answer: (body, status = 200) => resolve(Response.json(body, { status })),
    });
  })) as typeof fetch;
const next = () => {
  const call = calls.shift();
  if (!call) throw new Error('nothing was requested');
  return call;
};
const noop = () => {};

test('two watchers of one path share a request, and both hear about it', async () => {
  let heard = 0;
  const stops = [watch('/a', false, () => heard++), watch('/a', false, () => heard++)];
  const done = [load('/a', { join: true }), load('/a', { join: true })];
  assert.equal(calls.length, 1);
  next().answer([1]);
  await Promise.all(done);
  assert.deepEqual([stateOf('/a').data, heard], [[1], 2]);
  for (const stop of stops) stop();
  assert.equal(stateOf('/a').data, undefined, 'forgotten when nobody watches');
});

test('a reload replaces a request already running, whichever answers last', async () => {
  const stop = watch('/b', false, noop);
  load('/b');
  const reloaded = load('/b');
  const [old, fresh] = [next(), next()];
  assert.equal(old.signal.aborted, true);
  fresh.answer('new');
  await reloaded;
  old.answer('old');
  await new Promise((r) => setTimeout(r));
  assert.equal(stateOf('/b').data, 'new');
  stop();
});

test('kept data comes back when reopened, unless something changed since', async () => {
  const open = async (body: unknown) => {
    const stop = watch('/c', true, noop);
    const done = load('/c');
    next().answer(body);
    await done;
    return stop;
  };
  (await open(1))();
  assert.equal(stateOf('/c').data, 1);
  forget();
  assert.equal(stateOf('/c').data, undefined, 'dropped by a change on another page');

  const stop = await open(2);
  const before = load('/c');
  forget(); // a change while an older request is still running
  next().answer(3);
  await before;
  stop();
  assert.equal(stateOf('/c').data, undefined, 'the older answer is not trusted');
});

test('a failed refresh keeps the data; a failed first load reports the error', async () => {
  const stop = watch('/d', false, noop);
  let done = load('/d');
  next().answer({ error: { code: 'INTERNAL', message: 'Down' } }, 500);
  await done;
  assert.equal((stateOf('/d').error as Error).message, 'Down');
  clear('/d');
  done = load('/d');
  next().answer('ok');
  await done;
  done = load('/d');
  next().answer(null, 500);
  await done;
  assert.deepEqual(stateOf('/d'), { data: 'ok' });
  stop();
  calls = [];
});
