import type { Intent, Sequence } from '@agentry/shared';

/** AI service contract (docs/API.md → Internal contracts). Implemented with Claude; optional at runtime. */
export interface AiService {
  /** Plain-English description → validated plan. Throws AppError AI_DRAFT_FAILED / AI_UNAVAILABLE. */
  draftSequence(input: {
    description: string;
    campaign: { name: string; goal: string; goal_link: string };
  }): Promise<Sequence>;
  /** Never throws: falls back to conservative keyword rules that route anything unclear to a human. */
  classifyReply(input: {
    text: string;
    goal: string;
    lastOutbound: string | null;
  }): Promise<{ intent: Intent; summary: string }>;
}
