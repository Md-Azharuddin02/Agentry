import type { Check, Route, Sequence, Step, Target } from './index.js';

// Pure rules for the workflow graph: the editor and the sample API both use them.
// Steps are the nodes; `next`, `routes`, `yes` and `no` are the connections.

export type StepType = Step['type'];
export const MAX_STEPS = 50;
export const DISCORD_MAX = 2000;
export const VARIABLES = ['first_name', 'name', 'goal_link', 'onboarding_link', 'campaign'];

const ROUTES: [Route, string][] = [
  ['interested', 'Interested'],
  ['question', 'Question'],
  ['not_interested', 'Not interested'],
  ['no_reply', 'No reply'],
  ['other', 'Other'],
];
export const checks: Record<Check, string> = {
  replied: 'They have replied',
  has_discord: 'They have a Discord name',
  has_email: 'They have an email address',
  form_submitted: 'They have submitted the onboarding form',
  call_booked: 'They have booked the onboarding call',
  documents_done: 'They have sent the documents and signed',
};

export interface Output {
  id: string;
  label: string;
  target?: Target;
}

/** The ways out of a step, connected or not. */
export function outputs(step: Step): Output[] {
  switch (step.type) {
    case 'branch':
      return ROUTES.map(([id, label]) => ({ id, label, target: step.routes[id] }));
    case 'condition':
    case 'check_goal':
      return [
        { id: 'yes', label: 'Yes', target: step.yes },
        { id: 'no', label: 'No', target: step.no },
      ];
    case 'stop':
      return [];
    case 'update_status':
      return step.status === 'needs_human' ? [{ id: 'next', label: 'Next step', target: step.next }] : [];
    default:
      return [{ id: 'next', label: 'Next step', target: step.next }];
  }
}

function withOutput(step: Step, output: string, target: Target | undefined): Step {
  if (step.type === 'branch') return { ...step, routes: { ...step.routes, [output]: target } };
  return { ...step, [output]: target } as Step;
}

const replace = ({ steps }: Sequence, id: string, change: (step: Step) => Step): Sequence => ({
  steps: steps.map((s) => (s.id === id ? change(s) : s)),
});

export const updateStep = replace;
export const connect = (seq: Sequence, id: string, output: string, target: Target | undefined) =>
  replace(seq, id, (s) => withOutput(s, output, target));

export function removeStep({ steps }: Sequence, id: string): Sequence {
  return {
    steps: steps
      .filter((s) => s.id !== id)
      .map((s) => outputs(s).reduce((step, o) => (o.target === id ? withOutput(step, o.id, undefined) : step), s)),
  };
}

export function newStep({ steps }: Sequence, blank: DistributiveOmit<Step, 'id'>): Step {
  const highest = steps.reduce((max, s) => Math.max(max, Number(s.id.match(/^s(\d+)$/)?.[1] ?? 0)), 0);
  return { ...blank, id: `s${highest + 1}` } as Step;
}
export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/**
 * Adds a step where people expect it: under `afterId`, on its first free way out. When that step has a single
 * way out that is taken, the new step goes in between.
 */
export function insertAfter(seq: Sequence, step: Step, afterId: string | null): Sequence {
  const after = seq.steps.find((s) => s.id === afterId);
  const from = after?.position ?? { x: 0, y: 0 };
  let next = seq;
  let added = step;
  const position = { x: from.x, y: from.y + (seq.steps.length ? ROW : 0) };

  const ways = after ? outputs(after) : [];
  const free = ways.find((o) => !o.target);
  const [only] = ways;
  const [firstOut] = outputs(step);
  if (after && step.type !== 'trigger') {
    if (free) next = connect(next, after.id, free.id, step.id);
    else if (ways.length === 1 && only?.target && firstOut) {
      const below = reachable(seq, only.target);
      next = {
        steps: next.steps.map((s) =>
          below.has(s.id) && s.position ? { ...s, position: { ...s.position, y: s.position.y + ROW } } : s,
        ),
      };
      next = connect(next, after.id, only.id, step.id);
      added = withOutput(step, firstOut.id, only.target);
    }
  }
  const taken = (s: Step) =>
    s.position && Math.abs(s.position.x - position.x) < COLUMN && Math.abs(s.position.y - position.y) < ROW * 0.7;
  while (next.steps.some(taken)) position.x += COLUMN;
  return { steps: [...next.steps, { ...added, position }] };
}

/** Whether two workflows behave the same. Where steps sit on the canvas doesn't count. */
export function sameBehaviour(a: Sequence, b: Sequence): boolean {
  const key = (seq: Sequence) => JSON.stringify(inOrder(seq).steps.map((s) => ({ ...s, position: undefined })));
  return key(a) === key(b);
}

/** Steps that can be reached from `id`, including itself. */
export function reachable({ steps }: Sequence, id: string): Set<string> {
  const seen = new Set<string>();
  const visit = (stepId: string | undefined) => {
    const step = steps.find((s) => s.id === stepId);
    if (!step || seen.has(step.id)) return;
    seen.add(step.id);
    for (const o of outputs(step)) visit(o.target);
  };
  visit(id);
  return seen;
}

/** A reply ends a wait early only when their reply is read next, so a yes never brings a reminder forward. */
export function replyEndsWait(seq: Sequence, wait: Step & { type: 'wait' }): boolean {
  const readsReply = (id: string | undefined): boolean => {
    const step = seq.steps.find((s) => s.id === id);
    if (step?.type === 'branch') return true;
    if (step?.type !== 'condition' && step?.type !== 'check_goal') return false;
    return (step.type === 'condition' && step.check === 'replied') || outputs(step).some((o) => readsReply(o.target));
  };
  return readsReply(wait.next);
}

/** Workflows can't loop: that is what guarantees nobody is messaged forever. */
export function canConnect(seq: Sequence, from: string, to: string): boolean {
  const target = seq.steps.find((s) => s.id === to);
  return Boolean(target) && target?.type !== 'trigger' && !reachable(seq, to).has(from);
}

/** Puts every step before the steps it leads to, so "step 3 of 6" reads in running order. */
export function inOrder({ steps }: Sequence): Sequence {
  const done = new Set<string>();
  const ordered: Step[] = [];
  const visit = (step: Step | undefined) => {
    if (!step || done.has(step.id)) return;
    done.add(step.id);
    for (const o of outputs(step).reverse()) visit(steps.find((s) => s.id === o.target));
    ordered.unshift(step);
  };
  const triggers = steps.filter((s) => s.type === 'trigger');
  // Visited last ends up first.
  for (const step of [...steps.filter((s) => s.type !== 'trigger').reverse(), ...triggers]) visit(step);
  return { steps: ordered };
}

const COLUMN = 280;
const ROW = 140;

/** Top to bottom, one row per level. */
export function arrange(seq: Sequence): Sequence {
  const { steps } = inOrder(seq);
  const level = new Map(steps.map((s) => [s.id, 0]));
  for (const s of steps)
    for (const o of outputs(s))
      if (o.target) level.set(o.target, Math.max(level.get(o.target) ?? 0, (level.get(s.id) ?? 0) + 1));
  const rows = Map.groupBy(steps, (s) => level.get(s.id) ?? 0);
  return {
    steps: steps.map((s) => {
      const y = level.get(s.id) ?? 0;
      const row = rows.get(y) ?? [];
      return { ...s, position: { x: (row.indexOf(s) - (row.length - 1) / 2) * COLUMN, y: y * ROW } };
    }),
  };
}

/**
 * Readies a plan for the canvas. Plans written as a plain list (AI drafts, older campaigns) run top to bottom
 * without saying so, so their implied connections, start and end are made visible. Saved drafts pass through.
 */
export function openInEditor(seq: Sequence): Sequence {
  if (seq.steps.some((s) => s.position)) return seq;
  const list = seq.steps.map((s, i) =>
    (s.type === 'message' || s.type === 'wait') && !s.next ? { ...s, next: seq.steps[i + 1]?.id ?? 'end' } : s,
  );
  const steps: Step[] = list.some((s) => s.type === 'trigger')
    ? list
    : [{ id: 'start', type: 'trigger', next: list[0]?.id }, ...list];
  const needsEnd = steps.some((s) => outputs(s).some((o) => o.target === 'end')) && !steps.some((s) => s.id === 'end');
  return arrange({ steps: needsEnd ? [...steps, { id: 'end', type: 'stop' }] : steps });
}

/** The first step that does something: where new streamers begin. */
export function firstStep({ steps }: Sequence): Step | undefined {
  const trigger = steps.find((s) => s.type === 'trigger');
  return trigger ? steps.find((s) => s.id === trigger.next) : steps[0];
}

export interface Problem {
  stepId?: string;
  message: string;
}

/** Everything that must be fixed before publishing. */
export function findProblems(seq: Sequence): Problem[] {
  const { steps } = seq;
  const problems: Problem[] = [];
  const add = (message: string, stepId?: string) => problems.push({ message, stepId });
  const triggers = steps.filter((s) => s.type === 'trigger');
  if (triggers.length !== 1) add(triggers.length ? 'Keep only one trigger.' : 'Add a trigger to start the workflow.');
  if (!steps.some((s) => s.type === 'message')) add('Add at least one message.');
  if (steps.length > MAX_STEPS) add(`Use at most ${MAX_STEPS} steps.`);

  // Only where a branch comes loose, not every step after it.
  const connected = new Set(steps.flatMap((s) => outputs(s).map((o) => o.target)));
  for (const step of steps) {
    if (step.type === 'message') {
      if (!step.body.trim()) add('Write the message.', step.id);
      if (step.channel === 'email' && !step.subject?.trim()) add('Add an email subject.', step.id);
      if (step.channel === 'discord' && step.body.length > DISCORD_MAX)
        add('Shorten this to 2,000 characters, the most Discord allows.', step.id);
      for (const [, name = ''] of `${step.subject ?? ''} ${step.body}`.matchAll(/\{\{\s*(.*?)\s*\}\}/g))
        if (!VARIABLES.includes(name)) add(`{{${name}}} isn't a detail Agentry can fill in.`, step.id);
    }
    if (step.type === 'wait' && !(step.days >= 0.01 && step.days <= 60)) add('Wait between 0.01 and 60 days.', step.id);
    const all = outputs(step);
    for (const o of all) {
      if (steps.some((s) => s.id === o.target)) continue;
      add(all.length > 1 ? `Connect "${o.label}" to a step.` : 'Connect this to a next step or an End step.', step.id);
    }
    if (step.type !== 'trigger' && !connected.has(step.id)) add('Nothing leads to this step.', step.id);
  }
  // The editor prevents loops; this guards plans that come from elsewhere.
  if (steps.some((s) => outputs(s).some((o) => o.target && reachable(seq, o.target).has(s.id))))
    add("Remove the loop. A workflow can't return to an earlier step.");
  return problems;
}

export interface Scenario {
  reply: Route;
  goalDone: boolean;
  hasDiscord: boolean;
  hasEmail: boolean;
}

export interface Visit {
  step: Step;
  /** Id of the way out that was taken. */
  way?: string;
  /** Which way the workflow went, when there was a choice. */
  choice?: string;
}

/** Walks the workflow the way the engine would for one made-up streamer. Nothing is sent. */
export function simulate(seq: Sequence, scenario: Scenario): Visit[] {
  const answer: Record<Check, boolean> = {
    replied: scenario.reply !== 'no_reply',
    has_discord: scenario.hasDiscord,
    has_email: scenario.hasEmail,
    form_submitted: scenario.goalDone,
    call_booked: scenario.goalDone,
    documents_done: scenario.goalDone,
  };
  const visits: Visit[] = [];
  let step: Step | undefined = seq.steps.find((s) => s.type === 'trigger');
  while (step && visits.length < MAX_STEPS) {
    const all = outputs(step);
    const chosen: string =
      step.type === 'branch'
        ? scenario.reply
        : step.type === 'condition'
          ? answer[step.check]
            ? 'yes'
            : 'no'
          : step.type === 'check_goal'
            ? scenario.goalDone
              ? 'yes'
              : 'no'
            : 'next';
    const way = all.find((o) => o.id === chosen);
    visits.push({ step, way: way?.id, choice: all.length > 1 ? way?.label : undefined });
    step = seq.steps.find((s) => s.id === way?.target);
  }
  return visits;
}

/** Whether a message includes this detail. */
export const usesVariable = ({ subject = '', body }: { subject?: string; body: string }, name: string) =>
  [...`${subject} ${body}`.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].some((m) => m[1] === name);

export const fillVariables = (text: string, values: Record<string, string>) =>
  text.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, name: string) => values[name] ?? match);
