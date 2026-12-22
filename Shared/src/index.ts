// API contract shared by Backend and Frontend (docs/API.md).
// Types only. Workflow rules that both sides run live in workflow.ts.

// ---------- errors ----------
export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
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
/** What a condition step can look at. */
export type Check = 'replied' | 'has_discord' | 'has_email';

/** A target left out means the connection hasn't been made yet: fine in a draft, refused on publish. */
export type Step = {
  id: string;
  /** Place on the editor canvas. Missing on AI drafts, which are laid out when opened. */
  position?: { x: number; y: number };
} & (
  | { type: 'trigger'; next?: Target }
  | { type: 'message'; channel: Channel; subject?: string; body: string; next?: Target }
  | { type: 'wait'; days: number; next?: Target }
  /** Routes on how the AI classified the latest reply. */
  | { type: 'branch'; routes: Partial<Record<Route, Target>> }
  | { type: 'condition'; check: Check; yes?: Target; no?: Target }
  /** Has the booking or form for this campaign been completed? */
  | { type: 'check_goal'; yes?: Target; no?: Target }
  /** 'completed' and 'stopped' finish the workflow; 'needs_human' waits for a teammate to resume it. */
  | { type: 'update_status'; status: 'needs_human' | 'completed' | 'stopped'; next?: Target }
  | { type: 'stop' }
);

export interface Sequence {
  steps: Step[];
}

// ---------- resources ----------
/** Admins can also manage the team and the organization. */
export type Role = 'admin' | 'member';

export interface User {
  id: number;
  email: string;
  name: string;
  role: Role;
}

/** GET /auth/me */
export interface CurrentUser extends User {
  organization: string;
}

export interface Organization {
  name: string;
  /** IANA name, e.g. "Europe/London". */
  timezone: string;
}

/** Which emails the signed-in user gets from Agentry. */
export interface NotificationSettings {
  needs_reply: boolean;
  failures: boolean;
  connections: boolean;
  daily_summary: boolean;
}

export interface Counts {
  total: number;
  completed: number;
  in_progress: number;
  needs_human: number;
  dropped: number;
}

/** One row of GET /campaigns. */
export interface CampaignRow extends Counts {
  id: number;
  name: string;
  goal: string;
  status: CampaignStatus;
  created_at: string;
  owner: Person | null;
  /** Channels the plan's messages use. */
  channels: Channel[];
  last_activity_at: string | null;
}

export interface Campaign extends CampaignRow {
  goal_link: string;
  sequence: Sequence;
  webhook_token: string;
}

export type Person = Pick<User, 'id' | 'name'>;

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

export interface Contact {
  id: number;
  name: string;
  email: string | null;
  discord_id: string | null;
  discord_handle: string | null;
}

/** One row of GET /streamers. */
export interface StreamerRow extends Contact {
  /** Outreach status in the campaign with the latest activity; null when in no campaign. */
  status: EnrollmentStatus | null;
  campaigns: Person[];
  last_contact_at: string | null;
  last_reply_at: string | null;
}

export interface Participation {
  enrollment_id: number;
  campaign_id: number;
  campaign_name: string;
  status: EnrollmentStatus;
  step_id: string | null;
  next_run_at: string | null;
  sequence: Sequence;
}

/** Internal: never sent to the streamer. */
export interface Comment {
  id: number;
  author: Person;
  body: string;
  created_at: string;
}

export interface StreamerDetail extends Contact {
  notes: string;
  created_at: string;
  /** Latest activity first. */
  participations: Participation[];
  messages: Message[];
  events: (TimelineEvent & { enrollment_id: number })[];
  comments: Comment[];
}

export interface FailedExecution {
  enrollment_id: number;
  streamer: Person;
  campaign: Person;
  error: string;
  failed_at: string;
}

/** One day, in the organization's time zone. */
export interface DayActivity {
  /** YYYY-MM-DD */
  day: string;
  sent: number;
  replies: number;
  /** Goals reached. */
  conversions: number;
}

export interface Dashboard {
  active_campaigns: number;
  /** One entry per day of the chosen range, oldest first, including days with nothing. */
  daily: DayActivity[];
  /** Streamers messaged in the range, and how many of those replied and reached the goal in it. */
  funnel: { contacted: number; replied: number; converted: number };
  /** Outreach started and still going, with no reply yet. Not limited to the range. */
  pending: number;
  /** All outreach started, whatever happened next. Not limited to the range. */
  started: number;
  failures: FailedExecution[];
}

export interface WorkflowRow {
  campaign_id: number;
  name: string;
  campaign_status: CampaignStatus;
  steps: number;
  channels: Channel[];
  published_at: string | null;
  has_changes: boolean;
  edited_at: string | null;
}

/** A campaign's editable draft. The published version is Campaign.sequence. */
export interface WorkflowDetail extends WorkflowRow {
  goal_link: string;
  /** Streamers part-way through the published version. */
  in_progress: number;
  draft: Sequence;
}

/** One streamer's run through a campaign's workflow. */
export interface ExecutionRow {
  enrollment_id: number;
  status: EnrollmentStatus;
  streamer: Person;
  campaign: Person;
  step: Step | null;
  /** Channel of the latest message. */
  channel: Channel | null;
  error: string | null;
  next_run_at: string | null;
  updated_at: string;
}

export interface ExecutionEntry {
  id: string;
  kind: 'sent' | 'failed' | 'reply' | 'event';
  text: string;
  channel: Channel | null;
  created_at: string;
}

export interface ExecutionDetail extends ExecutionRow {
  /** The provider's own error text, for whoever has to fix it. */
  error_detail: string | null;
  /** Oldest first. */
  history: ExecutionEntry[];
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
  ai: { enabled: boolean; reads_replies: boolean };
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
  role: Role;
}
/** PUT /auth/password */
export interface ChangePasswordInput {
  current: string;
  password: string;
}
export interface UpdateUserInput {
  role: Role;
}
export interface CreateCampaignInput {
  name: string;
  goal?: string;
  goal_link?: string;
}
export type UpdateCampaignInput = Partial<CreateCampaignInput> & { sequence?: Sequence; owner_id?: number | null };
export interface UpdateStreamerInput {
  name?: string;
  email?: string;
  discord?: string;
  notes?: string;
}
export interface CommentInput {
  body: string;
}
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
