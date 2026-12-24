import type { Campaign, OnboardingSetup, Sequence } from '@agentry/shared';
import { DISCORD_MAX, findProblems, openInEditor, usesVariable, VARIABLES } from '@agentry/shared/workflow';
import { AppError } from '../http/errors.js';
import { SequenceBody } from '../modules/workflows/schema.js';
import { askGemini } from './gemini.js';

const text = { type: 'string' };
const step = (type: string, fields: Record<string, object>) => ({
  type: 'object',
  properties: { id: text, type: { type: 'string', enum: [type] }, ...fields },
  required: ['id', 'type', ...Object.keys(fields)],
});
const oneOf = (...values: string[]) => ({ type: 'string', enum: values });
const yesNo = { yes: text, no: text };
const SCHEMA = {
  type: 'object',
  properties: {
    steps: {
      type: 'array',
      items: {
        anyOf: [
          step('message', { channel: oneOf('discord'), body: text, next: text }),
          step('message', { channel: oneOf('email'), subject: text, body: text, next: text }),
          step('wait', { days: { type: 'number' }, next: text }),
          step('branch', {
            routes: {
              type: 'object',
              properties: { interested: text, question: text, not_interested: text, no_reply: text, other: text },
              required: ['interested', 'question', 'not_interested', 'no_reply', 'other'],
            },
          }),
          step('condition', {
            check: oneOf('replied', 'has_discord', 'has_email', 'form_submitted', 'call_booked', 'documents_done'),
            ...yesNo,
          }),
          step('check_goal', yesNo),
          step('update_status', { status: oneOf('needs_human', 'completed', 'stopped'), next: text }),
        ],
      },
    },
  },
  required: ['steps'],
};

const SYSTEM = `You design outreach workflows for an agency that contacts streamers by Discord and email.
Turn the team's description into a list of steps. The first step in the list runs first.
Give the steps the ids s1, s2, s3 and so on. "next", "yes", "no" and every route hold the id of a later step, or "end".
Never lead back to an earlier step. Every step except the first must be led to by another. Use 20 steps at most.
Steps:
- message: sends a Discord message (under ${DISCORD_MAX} characters) or an email with a subject.
- wait: pauses for a number of days, from 0.01 to 60. A reply ends it early when a branch or a check for a reply comes next.
- branch: goes by their latest reply. Put a wait before it, so they have time to answer.
- condition: checks whether they replied, have a Discord name or an email address, or submitted the onboarding form.
- check_goal: checks whether they completed the campaign's booking or form.
- update_status: needs_human hands them to a teammate; completed and stopped finish the workflow.

Follow the description: its channels, waiting times, order and wording come first. Where it leaves something open, build a complete workflow like this:
- First message: on Discord for those with a Discord name, by email for the others, using a has_discord condition. If the description names one channel only, use that one.
- After every message that hopes for an answer: a wait of 2 or 3 days, then a branch.
- no_reply: follow up twice at most, each time with something new to say and the last time saying it is the last. Switch to the other channel for the first follow-up. After the last one, "no_reply" goes to "end".
- interested: a message with the link, sent on the channel used last. Never send it before they said yes, unless told to.
- question and other: a needs_human step. not_interested: "end".
- After the link: wait 2 days, check_goal, one reminder with the link to those who haven't finished, wait 2 days, check_goal. Those still not finished go to a needs_human step, those finished to "end".
- A message never follows a wait directly, or people who already answered are asked again. Put a branch or check_goal in between.

The link:
- {{goal_link}} is the campaign's booking or form link. {{onboarding_link}} is each streamer's own onboarding page, with a form and, if set up, a call to book in Calendly, documents to send and an agreement to sign.
- Use one of them in a workflow, never both. Use {{onboarding_link}} when the onboarding page is on, or the description asks for onboarding or a Calendly call. Use {{goal_link}} otherwise.
- check_goal is true once everything behind the link is finished. form_submitted, call_booked and documents_done look at one part of onboarding: use them only to remind people of that part.

Messages:
- The first says who is writing (the agency's name), why this streamer, what is in it for them, and ends with one easy question. No "I hope this finds you well", no pressure.
- Discord: 2 to 4 short sentences, like a person typing. Email: a specific subject under 60 characters, a greeting, 2 or 3 short paragraphs and the agency's name at the end.
- Base them on the goal and the description. Never invent facts, numbers, brands, pay or people's names, and never leave a gap such as [name] to fill in.
- The only placeholders are ${VARIABLES.map((v) => `{{${v}}}`).join(', ')}. {{campaign}} is the team's internal name for the campaign: use it only if it reads well to a streamer.`;

/** What the AI should know about a campaign. Nothing about its streamers, and only whether there is a link. */
export type DraftContext = Pick<Campaign, 'name' | 'goal' | 'goal_link'> & {
  organization: string;
  onboarding: OnboardingSetup | null;
};

function describe({ name, goal, goal_link, organization, onboarding }: DraftContext): string {
  const parts = [
    onboarding?.fields.length && 'a form',
    onboarding?.call && 'a call to book',
    onboarding?.documents?.length && 'documents to send',
    onboarding?.agreement && 'an agreement to sign',
  ].filter(Boolean);
  return [
    `Agency: ${organization}`,
    `Campaign: ${name}`,
    `Goal of the campaign: ${goal || 'not given'}`,
    `Booking or form link: ${goal_link ? 'added' : 'not added yet'}`,
    `Onboarding page: ${onboarding?.enabled ? `on, with ${parts.join(' and ')}` : 'off'}`,
  ].join('\n');
}

/** What would keep a draft from being published, or from working well. */
function weaknesses(draft: Sequence): string[] {
  const seq = openInEditor(draft);
  const uses = (name: string) => seq.steps.some((s) => s.type === 'message' && usesVariable(s, name));
  const found = findProblems(seq).map(({ stepId, message }) => (stepId ? `${stepId}: ${message}` : message));
  if (uses('goal_link') && uses('onboarding_link')) found.push('Use {{goal_link}} or {{onboarding_link}}, not both.');
  for (const s of seq.steps) {
    const next = s.type === 'wait' && seq.steps.find((n) => n.id === s.next);
    if (next && next.type === 'message')
      found.push(
        `${s.id}: after this wait they are messaged again without reading their reply. Put a branch in between.`,
      );
    if (s.type === 'branch' && seq.steps.find((n) => n.id === s.routes.interested)?.type === 'stop')
      found.push(`${s.id}: "interested" ends the workflow. Send them the link instead.`);
  }
  return found;
}

const LIMIT_MS = 90_000;

/** Turns a description into a workflow for the editor. Nothing is saved; the team reviews it before publishing. */
export async function draftWorkflow(description: string, context: DraftContext): Promise<Sequence> {
  const started = Date.now();
  const input = `${describe(context)}\n\nDescription: ${description}`;
  const ask = async (text: string) => {
    const timeoutMs = LIMIT_MS - (Date.now() - started);
    const answer = await askGemini({ system: SYSTEM, input: text, schema: SCHEMA, thinking: 'medium', timeoutMs });
    const draft = SequenceBody.safeParse(answer);
    if (!draft.success || !draft.data.steps.some((s) => s.type === 'message'))
      throw new AppError('AI_DRAFT_FAILED', "The AI couldn't draft that. Try rewording it.");
    return draft.data;
  };
  const first = await ask(input);
  const problems = weaknesses(first);
  if (!problems.length) return first;
  // One more try. Whatever is left is shown in the editor, which refuses to publish until it is fixed.
  const second = await ask(
    `${input}\n\nYour draft: ${JSON.stringify(first)}\n\nImprove it, unless the description asks for it this way:\n${problems.join('\n')}`,
  ).catch(() => undefined);
  return second && weaknesses(second).length <= problems.length ? second : first;
}
