// API contract shared by Backend and Frontend (docs/API.md).
// Types only: every import is erased at compile time, so this package needs no build step.

// ---------- errors ----------
export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHENTICATED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'AI_UNAVAILABLE'
  | 'AI_DRAFT_FAILED'
  | 'CHANNEL_ERROR'
  | 'NOT_IMPLEMENTED'
  | 'INTERNAL';

/** Every non-2xx response has this body. `message` is written for a non-technical user. */
export interface ApiError {
  error: { code: ErrorCode; message: string; details?: unknown };
}

// ---------- enums ----------
export type CampaignStatus = 'draft' | 'active' | 'paused';
export type EnrollmentStatus = 'active' | 'completed' | 'stopped' | 'needs_human' | 'ended' | 'failed';
export type Channel = 'discord' | 'email';
export type Intent = 'interested' | 'not_interested' | 'question' | 'goal_done' | 'out_of_office' | 'other';
export type Route = 'interested' | 'question' | 'not_interested' | 'no_reply' | 'other';
/** A later step id, or 'end'. */
export type Target = string;

// ---------- plan ----------
export type Step =
  | { id: string; type: 'message'; channel: Channel; subject?: string; body: string; next?: Target }
  | { id: string; type: 'wait'; days: number; next?: Target }
  | { id: string; type: 'branch'; routes: Record<Route, Target> }
  | { id: string; type: 'stop' };

export interface Sequence {
  steps: Step[];
}

// ---------- resources ----------
export interface User {
  id: number;
  email: string;
  name: string;
}

export interface Counts {
  total: number;
  completed: number;
  in_progress: number;
  needs_human: number;
  dropped: number;
}

export interface Campaign extends Counts {
  id: number;
  name: string;
  goal: string;
  goal_link: string;
  status: CampaignStatus;
  sequence: Sequence;
  webhook_token: string;
  created_at: string;
}

export interface EnrollmentRow {
  id: number;
  status: EnrollmentStatus;
  step_id: string | null;
  next_run_at: string | null;
  updated_at: string;
  streamer_id: number;
  name: string;
  email: string | null;
  discord_id: string | null;
  discord_handle: string | null;
  last_reply_at: string | null;
  sent_count: number;
}

export interface Message {
  id: number;
  enrollment_id: number | null;
  streamer_id: number;
  channel: Channel;
  direction: 'out' | 'in';
  status: 'sent' | 'failed';
  step_id: string | null;
  subject: string | null;
  body: string;
  intent: Intent | null;
  summary: string | null;
  handled: boolean;
  sent_by: number | null;
  created_at: string;
}

export interface TimelineEvent {
  id: number;
  text: string;
  created_at: string;
}

export interface EnrollmentDetail extends Omit<EnrollmentRow, 'last_reply_at' | 'sent_count'> {
  notes: string;
  campaign_name: string;
  sequence: Sequence;
  messages: Message[];
  events: TimelineEvent[];
}

export interface InboxItem extends Message {
  name: string;
  enrollment_status: EnrollmentStatus | null;
  campaign_name: string | null;
  campaign_id: number | null;
}

export interface SystemStatus {
  channels: {
    discord: { enabled: boolean; connected: boolean; error: string | null };
    email: { enabled: boolean; receiving: boolean; connected: boolean; error: string | null };
  };
  ai: boolean;
}

// ---------- request bodies ----------
export interface LoginInput {
  email: string;
  password: string;
}
export interface CreateUserInput {
  name: string;
  email: string;
  password: string;
}
export interface CreateCampaignInput {
  name: string;
  goal?: string;
  goal_link?: string;
}
export type UpdateCampaignInput = Partial<CreateCampaignInput> & { sequence?: Sequence };
export interface DraftInput {
  description: string;
}
export interface ImportRow {
  name: string;
  email?: string;
  discord?: string;
  notes?: string;
}
export interface ImportInput {
  rows: ImportRow[];
}
export interface ImportResult {
  added: number;
  skipped: string[];
}
export interface ResumeInput {
  step_id?: string;
}
export interface ReplyInput {
  channel: Channel;
  body: string;
  subject?: string;
}
export interface Ok {
  ok: true;
}
