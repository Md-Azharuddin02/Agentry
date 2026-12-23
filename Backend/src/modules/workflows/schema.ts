import type { Sequence } from '@agentry/shared';
import { MAX_STEPS } from '@agentry/shared/workflow';
import { z } from 'zod';

// The shape only: a draft may be unfinished. findProblems() decides whether it can be published.
const target = z.string().max(40).optional();
const base = {
  id: z.string().min(1).max(40),
  position: z.object({ x: z.number(), y: z.number() }).optional(),
};
const Step = z.discriminatedUnion('type', [
  z.object({ ...base, type: z.literal('trigger'), next: target }),
  z.object({
    ...base,
    type: z.literal('message'),
    channel: z.enum(['discord', 'email']),
    subject: z.string().max(200, 'Keep email subjects under 200 characters.').optional(),
    body: z.string().max(4000, 'Keep messages under 4,000 characters.'),
    next: target,
  }),
  z.object({ ...base, type: z.literal('wait'), days: z.number(), next: target }),
  z.object({
    ...base,
    type: z.literal('branch'),
    routes: z.object({
      interested: target,
      question: target,
      not_interested: target,
      no_reply: target,
      other: target,
    }),
  }),
  z.object({
    ...base,
    type: z.literal('condition'),
    check: z.enum(['replied', 'has_discord', 'has_email', 'form_submitted', 'call_booked', 'documents_done']),
    yes: target,
    no: target,
  }),
  z.object({ ...base, type: z.literal('check_goal'), yes: target, no: target }),
  z.object({
    ...base,
    type: z.literal('update_status'),
    status: z.enum(['needs_human', 'completed', 'stopped']),
    next: target,
  }),
  z.object({ ...base, type: z.literal('stop') }),
]);

export const SequenceBody: z.ZodType<Sequence> = z.object({
  steps: z
    .array(Step)
    .max(MAX_STEPS, `A workflow can have up to ${MAX_STEPS} steps.`)
    .refine((steps) => new Set(steps.map((s) => s.id)).size === steps.length, 'Two steps have the same id.'),
});
/** The version a draft was based on. */
export const EditedAt = z.object({ edited_at: z.iso.datetime().nullable().optional() });
