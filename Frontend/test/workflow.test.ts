import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Sequence } from '@agentry/shared';
import {
  canConnect,
  connect,
  fillVariables,
  findProblems,
  firstStep,
  inOrder,
  insertAfter,
  newStep,
  openInEditor,
  outputs,
  removeStep,
  replyEndsWait,
  sameBehaviour,
  simulate,
} from '@agentry/shared/workflow';

// The example from docs/ARCHITECTURE.md §5: a plain list with implied order.
const list: Sequence = {
  steps: [
    { id: 's1', type: 'message', channel: 'discord', body: 'Hey {{first_name}}!' },
    { id: 's2', type: 'wait', days: 2 },
    {
      id: 's3',
      type: 'branch',
      routes: { interested: 's4', question: 's5', not_interested: 'end', no_reply: 's5', other: 's5' },
    },
    { id: 's4', type: 'message', channel: 'discord', body: 'Book: {{goal_link}}', next: 'end' },
    { id: 's5', type: 'message', channel: 'email', subject: 'Quick intro?', body: 'Hi' },
  ],
};
const plan = openInEditor(list);
const calm = { reply: 'no_reply', goalDone: false, hasDiscord: true, hasEmail: true } as const;

test('a list plan opens fully connected, placed and publishable', () => {
  assert.equal(firstStep(plan)?.id, 's1');
  assert.ok(plan.steps.every((s) => s.position));
  assert.deepEqual(findProblems(plan), []);
  assert.equal(openInEditor(plan), plan);
});

test('an empty plan opens with just a trigger', () => {
  assert.deepEqual(
    openInEditor({ steps: [] }).steps.map((s) => s.type),
    ['trigger'],
  );
});

test('loops and connections into the trigger are refused', () => {
  assert.equal(canConnect(plan, 's5', 's1'), false);
  assert.equal(canConnect(plan, 's1', 's1'), false);
  assert.equal(canConnect(plan, 's5', 'start'), false);
  assert.equal(canConnect(plan, 's4', 's5'), true);
  assert.ok(findProblems(connect(plan, 's5', 'next', 's2')).some((p) => p.message.includes('loop')));
});

test('removing a step clears connections to it, and that is reported', () => {
  const without = removeStep(plan, 's5');
  const branch = without.steps.find((s) => s.id === 's3');
  assert.ok(branch);
  assert.deepEqual(
    outputs(branch).map((o) => o.target),
    ['s4', undefined, 'end', undefined, undefined],
  );
  assert.equal(findProblems(without).filter((p) => p.stepId === 's3').length, 3);
});

test('problems: empty message, missing subject, unknown detail, unreachable step', () => {
  const extra = newStep(plan, { type: 'message', channel: 'email', body: '{{nickname}}' });
  assert.equal(extra.id, 's6');
  const messages = findProblems({ steps: [...plan.steps, extra] }).map((p) => p.message);
  assert.equal(messages.length, 4);
  assert.ok(messages.some((m) => m.includes('nickname')));
});

test('one missing connection is reported at both ends, not for every step after it', () => {
  assert.deepEqual(
    findProblems(connect(plan, 's2', 'next', undefined)).map((p) => p.stepId),
    ['s2', 's3'],
  );
});

test('order puts every step before the ones it leads to', () => {
  const ids = inOrder({ steps: plan.steps.toReversed() }).steps.map((s) => s.id);
  assert.equal(ids[0], 'start');
  for (const s of plan.steps)
    for (const o of outputs(s))
      assert.ok(ids.indexOf(s.id) < ids.indexOf(o.target ?? ''), `${s.id} before ${o.target}`);
});

test('simulate follows the reply', () => {
  const path = (reply: 'no_reply' | 'interested') => simulate(plan, { ...calm, reply }).map((v) => v.step.id);
  assert.deepEqual(path('no_reply'), ['start', 's1', 's2', 's3', 's5', 'end']);
  assert.deepEqual(path('interested'), ['start', 's1', 's2', 's3', 's4', 'end']);
});

test('fillVariables leaves unknown names visible', () => {
  assert.equal(fillVariables('{{ name }} {{x}}', { name: 'Ana' }), 'Ana {{x}}');
});

test('a new step goes in between, or on the first free way out', () => {
  const wait = newStep(plan, { type: 'wait', days: 1 });
  const between = insertAfter(plan, wait, 's1');
  const next = (seq: Sequence, id: string) => outputs(seq.steps.find((s) => s.id === id) ?? wait)[0]?.target;
  assert.equal(next(between, 's1'), wait.id);
  assert.equal(next(between, wait.id), 's2');
  assert.deepEqual(findProblems(between), []);

  const start = openInEditor({ steps: [] });
  const chained = insertAfter(start, wait, 'start');
  assert.equal(next(chained, 'start'), wait.id);

  // An End step has no way out, so it must not cut off what follows.
  const end = newStep(plan, { type: 'stop' });
  assert.equal(next(insertAfter(plan, end, 's1'), 's1'), 's2');
});

test('new steps never land on top of another step', () => {
  let seq = plan;
  for (let i = 0; i < 4; i++) seq = insertAfter(seq, newStep(seq, { type: 'stop' }), 's3');
  const spots = seq.steps.map((s) => `${s.position?.x},${s.position?.y}`);
  assert.equal(new Set(spots).size, spots.length);
});

test('moving a step is not a change to publish', () => {
  const moved = { steps: plan.steps.map((s) => ({ ...s, position: { x: 1, y: 1 } })) };
  assert.ok(sameBehaviour(plan, moved));
  assert.equal(sameBehaviour(plan, connect(plan, 's5', 'next', undefined)), false);
});

test('a reply ends a wait only when the reply is read before the next message', () => {
  const ends = (...after: Sequence['steps']) => {
    const wait = { id: 'w', type: 'wait', days: 2, next: after[0]?.id } as const;
    return replyEndsWait({ steps: [wait, ...after, { id: 'end', type: 'stop' }] }, wait);
  };
  const reminder = { id: 'm', type: 'message', channel: 'email', subject: 's', body: 'b', next: 'b' } as const;
  const branch = {
    id: 'b',
    type: 'branch',
    routes: { interested: 'end', question: 'end', not_interested: 'end', no_reply: 'end', other: 'end' },
  } as const;
  const goal = (no: string) => ({ id: 'g', type: 'check_goal', yes: 'end', no }) as const;
  assert.equal(ends(branch), true);
  assert.equal(ends({ id: 'c', type: 'condition', check: 'replied', yes: 'end', no: 'm' }, reminder, branch), true);
  assert.equal(ends(goal('b'), branch), true);
  assert.equal(ends(goal('m'), reminder, branch), false);
  assert.equal(ends(reminder, branch), false);
});
