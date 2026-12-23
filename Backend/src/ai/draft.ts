import type { Sequence } from '@agentry/shared';
import { DISCORD_MAX, VARIABLES } from '@agentry/shared/workflow';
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
Unless told otherwise, send "question" and "other" to a needs_human step, and "not_interested" to "end".
Unless told otherwise, don't stop at a yes: after sending {{goal_link}}, wait 2 days, use check_goal, send a reminder to those who haven't finished, wait again, and use check_goal once more. Those still not finished go to a needs_human step.
Messages are short, friendly and plain, with no invented facts. The only placeholders allowed are ${VARIABLES.map((v) => `{{${v}}}`).join(', ')}.
Use {{goal_link}} for the booking or form link.
Use {{onboarding_link}}, form_submitted, call_booked and documents_done only when the description mentions onboarding: it is the streamer's own onboarding page, with a form and sometimes a call to book, documents to send and an agreement to sign.`;

/** Turns a description into a workflow for the editor. Nothing is saved; the team reviews it before publishing. */
export async function draftWorkflow(description: string, goal: string): Promise<Sequence> {
  const answer = await askGemini({
    system: SYSTEM,
    input: `Goal of the campaign: ${goal || 'not given'}\n\nDescription: ${description}`,
    schema: SCHEMA,
    thinking: 'medium',
    timeoutMs: 90_000,
  });
  const draft = SequenceBody.safeParse(answer);
  // Smaller problems are left in: the editor points them out and refuses to publish until they are fixed.
  if (!draft.success || !draft.data.steps.some((s) => s.type === 'message'))
    throw new AppError('AI_DRAFT_FAILED', "The AI couldn't draft that. Try rewording it.");
  return draft.data;
}
