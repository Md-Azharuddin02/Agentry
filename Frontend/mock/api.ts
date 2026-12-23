import type {
  CallBookedInput,
  Campaign,
  CampaignRow,
  ChangePasswordInput,
  CommentInput,
  CreateCampaignInput,
  CreateUserInput,
  CurrentUser,
  Dashboard,
  EnrollmentRow,
  ErrorCode,
  ExecutionDetail,
  ExecutionRow,
  ImportInput,
  ImportResult,
  InboxItem,
  Message,
  NotificationSettings,
  Ok,
  OnboardingDetail,
  OnboardingSetup,
  Organization,
  Portal,
  ReplyInput,
  ResumeInput,
  Sequence,
  SignInput,
  StreamerDetail,
  StreamerRow,
  SubmitFormInput,
  SystemStatus,
  UpdateCampaignInput,
  UpdateStreamerInput,
  UpdateUserInput,
  User,
  WorkflowDetail,
  WorkflowInput,
  WorkflowRow,
} from '@agentry/shared';
import { checkAnswers, nameProblem, setupProblems, starterSetup } from '@agentry/shared/onboarding';
import { findProblems, firstStep, inOrder, MAX_STEPS, openInEditor, sameBehaviour } from '@agentry/shared/workflow';
import {
  type CampaignRecord,
  createDb,
  type EnrollmentRecord,
  type OnboardingRecord,
  type StreamerRecord,
  sampleCall,
  sampleCalls,
} from './seed.ts';

/**
 * Development-only sample API (docs/API.md). vite.config.ts serves it in place of the backend.
 * Data lives in memory and resets when the dev server restarts. Nothing is ever sent.
 */
export interface Result {
  status: number;
  body: unknown;
}

class Failure extends Error {
  status: number;
  code: ErrorCode;
  details?: unknown;
  constructor(status: number, code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
const invalid = (message: string) => new Failure(400, 'VALIDATION_ERROR', message);
const missing = (what: string) => new Failure(404, 'NOT_FOUND', `${what} not found. It may have been deleted.`);

const newest = (a: { created_at: string }, b: { created_at: string }) => b.created_at.localeCompare(a.created_at);
const latest = (times: string[]) => times.reduce<string | null>((max, t) => (max && max > t ? max : t), null);
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

export function createMockApi() {
  const db = createDb();
  let user: User | null = db.users[0] ?? null;
  const notifications = new Map<number, NotificationSettings>();
  const ok: Ok = { ok: true };
  const now = () => new Date().toISOString();
  const nextId = (list: { id: number }[]) => list.reduce((max, r) => Math.max(max, r.id), 0) + 1;

  const find = <T extends { id: number }>(list: T[], id: string | undefined, what: string): T => {
    const row = list.find((r) => r.id === Number(id));
    if (!row) throw missing(what);
    return row;
  };
  const person = ({ id, name }: { id: number; name: string }) => ({ id, name });
  const currentUser = () => {
    if (!user) throw new Failure(401, 'UNAUTHENTICATED', 'Please sign in');
    return user;
  };
  const requireAdmin = () => {
    if (currentUser().role !== 'admin') throw new Failure(403, 'FORBIDDEN', 'Only admins can change this.');
  };
  /** Nobody can change their own role or remove themselves, so there is always an admin left. */
  const teammate = (id: string | undefined): User => {
    requireAdmin();
    const other = find(db.users, id, 'Team member');
    if (other.id === currentUser().id) throw invalid("You can't change your own access. Ask another admin.");
    return other;
  };
  const checkNewPassword = (password: unknown) => {
    if (typeof password !== 'string' || password.length < 8)
      throw invalid('Use a password with at least 8 characters.');
  };
  const addEvent = (e: EnrollmentRecord, message: string) => {
    db.events.push({ id: nextId(db.events), enrollment_id: e.id, text: message, created_at: now() });
    e.updated_at = now();
  };

  const campaignRow = (c: CampaignRecord): CampaignRow => {
    const rows = db.enrollments.filter((e) => e.campaign_id === c.id);
    const count = (...statuses: string[]) => rows.filter((e) => statuses.includes(e.status)).length;
    const owner = db.users.find((u) => u.id === c.owner_id);
    return {
      id: c.id,
      name: c.name,
      goal: c.goal,
      status: c.status,
      created_at: c.created_at,
      owner: owner ? person(owner) : null,
      channels: [...new Set(c.sequence.steps.flatMap((s) => (s.type === 'message' ? [s.channel] : [])))],
      last_activity_at: latest(rows.map((e) => e.updated_at)),
      total: rows.length,
      completed: count('completed'),
      in_progress: count('active'),
      needs_human: count('needs_human'),
      dropped: count('stopped', 'ended', 'failed'),
    };
  };
  const campaign = (c: CampaignRecord): Campaign => ({
    ...campaignRow(c),
    goal_link: c.goal_link,
    sequence: c.sequence,
    webhook_token: c.webhook_token,
  });
  const applyCampaign = (c: CampaignRecord, input: UpdateCampaignInput) => {
    if (input.name !== undefined) {
      const name = text(input.name);
      if (!name || name.length > 120) throw invalid('Enter a campaign name of up to 120 characters.');
      c.name = name;
    }
    if (input.goal !== undefined) c.goal = text(input.goal);
    if (input.goal_link !== undefined) {
      const link = text(input.goal_link);
      if (link && !/^https?:\/\//.test(link)) throw invalid('Enter the full goal link, starting with https://');
      c.goal_link = link;
    }
    if (input.owner_id !== undefined) c.owner_id = input.owner_id;
  };

  const participations = (streamerId: number) =>
    db.enrollments
      .filter((e) => e.streamer_id === streamerId)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map((e) => ({ e, c: find(db.campaigns, String(e.campaign_id), 'Campaign') }));
  const lastMessage = (messages: Message[], direction: 'in' | 'out') =>
    latest(messages.filter((m) => m.direction === direction).map((m) => m.created_at));

  const noFiles = () => new Failure(501, 'NOT_IMPLEMENTED', 'The sample data has no files to download.');
  const onboardingOf = (e: EnrollmentRecord) => db.onboardings.find((o) => o.enrollment_id === e.id);
  const hasOnboarding = (e: EnrollmentRecord) =>
    Boolean(find(db.campaigns, String(e.campaign_id), 'Campaign').onboarding?.enabled || onboardingOf(e)?.form_at);
  const documentsDone = (o: OnboardingRecord, setup?: OnboardingSetup | null) =>
    Boolean(o.signature || !setup?.agreement) &&
    !setup?.documents?.some((d) => d.required && !o.documents.some((f) => f.field === d.id));
  const onboarding = (e: EnrollmentRecord): OnboardingDetail => {
    if (!hasOnboarding(e)) throw missing('Onboarding');
    const o = onboardingOf(e);
    const setup = find(db.campaigns, String(e.campaign_id), 'Campaign').onboarding;
    const done = o?.form_at && (o.call ? o.call.ends_at < now() : !setup?.call);
    return {
      enrollment_id: e.id,
      streamer: person(find(db.streamers, String(e.streamer_id), 'Streamer')),
      campaign: person(find(db.campaigns, String(e.campaign_id), 'Campaign')),
      status: done
        ? documentsDone(o, setup)
          ? 'completed'
          : 'documents_pending'
        : o?.call
          ? 'call_booked'
          : o?.form_at
            ? 'form_submitted'
            : o
              ? 'pending'
              : 'not_invited',
      call_at: o?.call?.starts_at ?? null,
      call: o?.call ?? null,
      expires_at: o?.token ? o.expires_at : null,
      invited_at: o?.created_at ?? null,
      submitted_at: o?.form_at ?? null,
      link: o?.token ? `${globalThis.location?.origin ?? 'http://localhost:5173'}/welcome/${o.token}` : null,
      answers: o?.answers ?? null,
      documents: (o?.documents ?? []).map(({ field: _field, ...d }) => d),
      signature: o?.signature ?? null,
    };
  };
  /** The streamer's own page: no sign-in, only the token. */
  const portal = (
    method: string,
    token: string,
    action: string | undefined,
    field: string | undefined,
    body: unknown,
  ): Portal | Ok => {
    const o = db.onboardings.find((row) => row.token === token && row.expires_at > now());
    const e = db.enrollments.find((row) => row.id === o?.enrollment_id);
    const setup = db.campaigns.find((c) => c.id === e?.campaign_id)?.onboarding;
    if (!o || !e || !setup?.enabled)
      throw new Failure(404, 'NOT_FOUND', "This link doesn't work any more. Ask the person who sent it for a new one.");
    if (method === 'GET' && !action)
      return {
        organization: db.organization.name,
        first_name: find(db.streamers, String(e.streamer_id), 'Streamer').name.split(' ')[0] ?? '',
        title: setup.title,
        intro: setup.intro,
        fields: setup.fields,
        submitted_at: o.form_at,
        call: setup.call
          ? { minutes: setup.call.minutes, booking_url: o.form_at && !o.call ? setup.call.url : null, booked: o.call }
          : null,
        documents: (setup.documents ?? []).map((d) => ({ ...d, sent: o.documents.some((f) => f.field === d.id) })),
        agreement: setup.agreement
          ? {
              ...(o.signature ?? setup.agreement),
              version: (o.signature ?? setup.agreement).text,
              signed: o.signature && { name: o.signature.name, at: o.signature.signed_at },
            }
          : null,
      };
    const finish = () => {
      if (!o.form_at || (setup.call && !o.call) || !documentsDone(o, setup)) return ok;
      e.status = 'completed';
      e.next_run_at = null;
      return ok;
    };
    if (method === 'POST' && action === 'call') {
      if (!(body as CallBookedInput).invitee) throw invalid('Book a time first.');
      o.call ??= sampleCall(Date.now() + 3 * 86_400_000);
      addEvent(e, 'Call booked');
      return finish();
    }
    if (method === 'PUT' && action === 'documents') {
      const wanted = setup.documents?.find((d) => d.id === field);
      if (!wanted) throw new Failure(404, 'NOT_FOUND', "This document isn't needed any more.");
      const id = nextId(db.onboardings.flatMap((row) => row.documents));
      // The sample keeps no files, only that one was sent.
      const file = { name: 'document.pdf', size: 100_000, uploaded_at: now() };
      o.documents.push({ id, field: wanted.id, label: wanted.label, ...file });
      addEvent(e, `Document sent: ${wanted.label}`);
      return finish();
    }
    if (method === 'POST' && action === 'agreement') {
      const { version, name, agreed } = body as SignInput;
      const problem = nameProblem(name ?? '');
      if (problem || !agreed) throw invalid(problem ?? 'Tick the box to agree.');
      if (!setup.agreement || o.signature) throw new Failure(409, 'CONFLICT', 'This agreement was already signed.');
      if (version !== setup.agreement.text)
        throw new Failure(
          409,
          'CONFLICT',
          'The agreement has changed since you opened this page. Please read it again.',
        );
      o.signature = { ...setup.agreement, name: name.trim(), signed_at: now(), ip: null, browser: null };
      addEvent(e, `Agreement signed by ${o.signature.name}`);
      return finish();
    }
    if (action === 'agreement') throw noFiles();
    if (method !== 'POST' || action !== 'form') throw new Failure(501, 'NOT_IMPLEMENTED', 'Not built yet');
    const { answers, errors } = checkAnswers(setup.fields, (body as SubmitFormInput).answers ?? {});
    if (Object.keys(errors).length)
      throw new Failure(400, 'VALIDATION_ERROR', 'Some answers need another look.', { fields: errors });
    if (o.form_at) throw new Failure(409, 'CONFLICT', 'This form was already sent.');
    o.form_at = now();
    o.answers = setup.fields.flatMap(({ id, label, type }) => {
      const value = answers[id];
      return value === undefined ? [] : [{ id, label, type, value }];
    });
    addEvent(e, 'Onboarding form submitted');
    return finish();
  };

  const streamerRow = (s: StreamerRecord): StreamerRow => {
    const rows = participations(s.id);
    const messages = db.messages.filter((m) => m.streamer_id === s.id);
    return {
      id: s.id,
      name: s.name,
      email: s.email,
      discord_id: s.discord_id,
      discord_handle: s.discord_handle,
      status: rows[0]?.e.status ?? null,
      campaigns: rows.map(({ c }) => person(c)),
      last_contact_at: lastMessage(messages, 'out'),
      last_reply_at: lastMessage(messages, 'in'),
    };
  };
  const streamerDetail = (s: StreamerRecord): StreamerDetail => {
    const rows = participations(s.id);
    return {
      ...s,
      participations: rows.map(({ e, c }) => ({
        enrollment_id: e.id,
        campaign_id: c.id,
        campaign_name: c.name,
        status: e.status,
        step_id: e.step_id,
        next_run_at: e.next_run_at,
        sequence: c.sequence,
        onboarding: hasOnboarding(e) ? onboarding(e).status : null,
      })),
      messages: db.messages.filter((m) => m.streamer_id === s.id),
      events: db.events.filter((ev) => rows.some(({ e }) => e.id === ev.enrollment_id)),
      comments: db.comments.filter((c) => c.streamer_id === s.id),
    };
  };
  const discordFields = (value: string) =>
    /^\d{17,20}$/.test(value)
      ? { discord_id: value, discord_handle: null }
      : { discord_id: null, discord_handle: value.replace(/^@/, '') || null };

  const dashboard = (days: number, mine: boolean): Dashboard => {
    const campaigns = db.campaigns.filter((c) => !mine || c.owner_id === currentUser().id);
    const enrollments = db.enrollments.filter((e) => campaigns.some((c) => c.id === e.campaign_id));
    const ids = new Set<number | null>(enrollments.map((e) => e.id));
    const messages = db.messages.filter((m) => !mine || ids.has(m.enrollment_id));
    const localDay = (at: string | number) =>
      new Date(at).toLocaleDateString('sv', { timeZone: db.organization.timezone });
    const range = Array.from({ length: days }, (_, i) => localDay(Date.now() - (days - 1 - i) * 86_400_000));
    const inRange = (at: string) => localDay(at) >= (range[0] ?? '');
    const sent = messages.filter((m) => m.direction === 'out' && m.status === 'sent');
    const replies = messages.filter((m) => m.direction === 'in');
    const goals = enrollments.filter((e) => e.status === 'completed');
    const started = enrollments.filter((e) => sent.some((m) => m.enrollment_id === e.id));
    const reached = [...new Set(sent.filter((m) => inRange(m.created_at)).map((m) => m.streamer_id))];
    return {
      active_campaigns: campaigns.filter((c) => c.status === 'active').length,
      daily: range.map((day) => ({
        day,
        sent: sent.filter((m) => localDay(m.created_at) === day).length,
        replies: replies.filter((m) => localDay(m.created_at) === day).length,
        conversions: goals.filter((e) => localDay(e.updated_at) === day).length,
      })),
      funnel: {
        contacted: reached.length,
        replied: reached.filter((id) => replies.some((m) => m.streamer_id === id && inRange(m.created_at))).length,
        converted: reached.filter((id) => goals.some((e) => e.streamer_id === id && inRange(e.updated_at))).length,
      },
      pending: started.filter((e) => e.status === 'active' && !replies.some((m) => m.enrollment_id === e.id)).length,
      started: started.length,
      failures: enrollments
        .filter((e) => e.status === 'failed')
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
        .map((e) => ({
          enrollment_id: e.id,
          streamer: person(find(db.streamers, String(e.streamer_id), 'Streamer')),
          campaign: person(find(db.campaigns, String(e.campaign_id), 'Campaign')),
          error: db.events.findLast((ev) => ev.enrollment_id === e.id)?.text ?? 'Unknown error',
          failed_at: e.updated_at,
        })),
    };
  };

  const workflowRow = (c: CampaignRecord): WorkflowRow => ({
    campaign_id: c.id,
    name: c.name,
    campaign_status: c.status,
    steps: c.draft.steps.filter((s) => s.type !== 'trigger' && s.type !== 'stop').length,
    channels: [...new Set(c.draft.steps.flatMap((s) => (s.type === 'message' ? [s.channel] : [])))],
    published_at: c.published_at,
    has_changes: !sameBehaviour(c.draft, c.sequence),
    edited_at: c.edited_at,
  });
  const workflow = (c: CampaignRecord): WorkflowDetail => ({
    ...workflowRow(c),
    goal_link: c.goal_link,
    in_progress: db.enrollments.filter((e) => e.campaign_id === c.id && e.status === 'active' && e.step_id).length,
    draft: c.draft,
  });

  const execution = (e: EnrollmentRecord): ExecutionDetail => {
    const c = find(db.campaigns, String(e.campaign_id), 'Campaign');
    const messages = db.messages.filter((m) => m.enrollment_id === e.id);
    const events = db.events.filter((ev) => ev.enrollment_id === e.id);
    const failed = e.status === 'failed';
    return {
      enrollment_id: e.id,
      status: e.status,
      streamer: person(find(db.streamers, String(e.streamer_id), 'Streamer')),
      campaign: person(c),
      step: c.sequence.steps.find((s) => s.id === e.step_id) ?? null,
      channel: messages.at(-1)?.channel ?? null,
      error: failed ? (events.at(-1)?.text ?? 'Unknown error') : null,
      error_detail: !failed
        ? null
        : messages.at(-1)?.channel === 'discord'
          ? 'Discord 50007: Cannot send messages to this user'
          : 'SMTP 550 5.1.1 Recipient address rejected: user unknown',
      next_run_at: e.next_run_at,
      updated_at: e.updated_at,
      history: [
        ...messages.map((m) => ({
          id: `m${m.id}`,
          kind: m.direction === 'in' ? ('reply' as const) : m.status,
          text:
            m.direction === 'in'
              ? `Replied: ${m.summary ?? m.body}`
              : `${m.status === 'failed' ? "Couldn't send" : 'Sent'}: ${m.body}`,
          channel: m.channel,
          created_at: m.created_at,
        })),
        ...events.map((ev) => ({
          id: `e${ev.id}`,
          kind: 'event' as const,
          text: ev.text,
          channel: null,
          created_at: ev.created_at,
        })),
      ].sort((a, b) => a.created_at.localeCompare(b.created_at)),
    };
  };
  const started = (e: EnrollmentRecord) => Boolean(e.step_id) || db.messages.some((m) => m.enrollment_id === e.id);

  const importRows = (c: CampaignRecord, { rows }: ImportInput): ImportResult => {
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 2000)
      throw invalid('Import between 1 and 2,000 rows.');
    const result: ImportResult = { added: 0, skipped: [] };
    for (const [i, row] of rows.entries()) {
      const name = text(row.name);
      const email = text(row.email).toLowerCase() || null;
      const discord = discordFields(text(row.discord));
      const handle = discord.discord_handle?.toLowerCase();
      if (!name) {
        result.skipped.push(`Row ${i + 1}: needs a name`);
        continue;
      }
      if (!email && !discord.discord_id && !handle) {
        result.skipped.push(`Row ${i + 1} (${name}): needs an email or Discord`);
        continue;
      }
      let streamer = db.streamers.find(
        (s) =>
          (email && s.email === email) ||
          (discord.discord_id && s.discord_id === discord.discord_id) ||
          (handle && s.discord_handle?.toLowerCase() === handle),
      );
      if (!streamer) {
        streamer = {
          id: nextId(db.streamers),
          name,
          email,
          ...discord,
          notes: text(row.notes),
          created_at: now(),
          unsubscribed_at: null,
        };
        db.streamers.push(streamer);
      }
      const streamerId = streamer.id;
      if (db.enrollments.some((e) => e.campaign_id === c.id && e.streamer_id === streamerId)) {
        result.skipped.push(`${streamer.name} is already in this campaign`);
        continue;
      }
      const enrollment: EnrollmentRecord = {
        id: nextId(db.enrollments),
        campaign_id: c.id,
        streamer_id: streamerId,
        status: 'active',
        step_id: c.status === 'active' ? (firstStep(c.sequence)?.id ?? null) : null,
        next_run_at: c.status === 'active' ? now() : null,
        updated_at: now(),
      };
      db.enrollments.push(enrollment);
      addEvent(enrollment, `Added to ${c.name}`);
      result.added++;
    }
    return result;
  };

  type Handler = (id: string | undefined, body: never, query: URLSearchParams) => unknown;
  const routes: Record<string, Handler> = {
    'POST /auth/logout': () => {
      user = null;
      return ok;
    },
    'GET /auth/me': (): CurrentUser => ({ ...currentUser(), organization: db.organization.name }),
    // Any password signs in to the sample data, so there is nothing to store.
    'PUT /auth/password': (_id, body: ChangePasswordInput) => {
      if (!body.current) throw invalid('Your current password is wrong.');
      checkNewPassword(body.password);
      return ok;
    },
    'PUT /users/:id/password': (id, body: { password?: string }) => {
      teammate(id);
      checkNewPassword(body.password);
      return ok;
    },
    'GET /users': () => db.users,
    'POST /users': (_id, body: CreateUserInput) => {
      requireAdmin();
      const name = text(body.name);
      const email = text(body.email).toLowerCase();
      if (!name) throw invalid('Enter a name.');
      if (!/^\S+@\S+\.\S+$/.test(email)) throw invalid('Enter a valid email address.');
      checkNewPassword(body.password);
      if (body.role !== 'admin' && body.role !== 'member') throw invalid('Choose a role.');
      if (db.users.some((u) => u.email === email)) throw invalid('That email already has an account');
      const added: User = { id: nextId(db.users), name, email, role: body.role };
      db.users.push(added);
      return added;
    },
    'PATCH /users/:id': (id, body: UpdateUserInput) => {
      const other = teammate(id);
      if (body.role !== 'admin' && body.role !== 'member') throw invalid('Choose a role.');
      other.role = body.role;
      return other;
    },
    'DELETE /users/:id': (id) => {
      const other = teammate(id);
      db.users = db.users.filter((u) => u !== other);
      for (const c of db.campaigns) if (c.owner_id === other.id) c.owner_id = null;
      return ok;
    },
    'GET /organization': () => db.organization,
    'PATCH /organization': (_id, body: Partial<Organization>) => {
      requireAdmin();
      const next = { ...db.organization, ...body, name: text(body.name ?? db.organization.name) };
      if (!next.name || next.name.length > 80) throw invalid('Enter a name of up to 80 characters.');
      if (!Intl.supportedValuesOf('timeZone').includes(next.timezone) && next.timezone !== 'UTC')
        throw invalid('Choose a time zone.');
      db.organization = { name: next.name, timezone: next.timezone };
      return db.organization;
    },
    'GET /notifications': (): NotificationSettings =>
      notifications.get(currentUser().id) ?? {
        needs_reply: true,
        failures: true,
        connections: true,
        calls: true,
        daily_summary: false,
      },
    'PUT /notifications': (_id, body: NotificationSettings) => {
      const { needs_reply, failures, connections, calls, daily_summary } = body;
      const next = { needs_reply, failures, connections, calls, daily_summary };
      if (Object.values(next).some((v) => typeof v !== 'boolean')) throw invalid('Choose on or off for each email.');
      notifications.set(currentUser().id, next);
      return next;
    },
    'GET /status': (): SystemStatus => ({
      channels: {
        discord: { enabled: true, connected: true, error: null },
        email: { enabled: true, receiving: true, connected: false, error: 'The mailbox password was rejected.' },
      },
      ai: { enabled: true, reads_replies: true },
      calendly: { enabled: true, connected: true, live: true, error: null },
      files: { used: 42_000_000, limit: 500 * 1024 * 1024 },
    }),
    'GET /dashboard': (_id, _body, query) => dashboard(Number(query.get('days')) || 7, query.has('mine')),

    'GET /campaigns': () => db.campaigns.toSorted(newest).map(campaignRow),
    'POST /campaigns': (_id, body: CreateCampaignInput) => {
      const record: CampaignRecord = {
        id: nextId(db.campaigns),
        name: '',
        goal: '',
        goal_link: '',
        status: 'draft',
        sequence: { steps: [] },
        draft: { steps: [] },
        published_at: null,
        edited_at: null,
        webhook_token: `sample-token-${nextId(db.campaigns)}`,
        created_at: now(),
        owner_id: currentUser().id,
        onboarding: null,
      };
      applyCampaign(record, { ...body, name: text(body.name) });
      db.campaigns.push(record);
      return campaign(record);
    },
    'GET /campaigns/:id': (id) => campaign(find(db.campaigns, id, 'Campaign')),
    'PATCH /campaigns/:id': (id, body: UpdateCampaignInput) => {
      const record = find(db.campaigns, id, 'Campaign');
      applyCampaign(record, body);
      return campaign(record);
    },
    'DELETE /campaigns/:id': (id) => {
      const { id: campaignId } = find(db.campaigns, id, 'Campaign');
      const gone = new Set(db.enrollments.filter((e) => e.campaign_id === campaignId).map((e) => e.id));
      db.campaigns = db.campaigns.filter((c) => c.id !== campaignId);
      db.enrollments = db.enrollments.filter((e) => !gone.has(e.id));
      db.messages = db.messages.filter((m) => !gone.has(m.enrollment_id ?? 0));
      db.events = db.events.filter((e) => !gone.has(e.enrollment_id));
      return ok;
    },
    'POST /campaigns/:id/launch': (id) => {
      const record = find(db.campaigns, id, 'Campaign');
      const first = firstStep(record.sequence);
      if (!first) throw invalid(`${record.name} has no published workflow yet, so it can't be launched.`);
      record.status = 'active';
      for (const e of db.enrollments) {
        if (e.campaign_id !== record.id || e.status !== 'active' || e.step_id) continue;
        e.step_id = first.id;
        e.next_run_at = now();
      }
      return campaign(record);
    },
    'POST /campaigns/:id/pause': (id) => {
      const record = find(db.campaigns, id, 'Campaign');
      record.status = 'paused';
      return campaign(record);
    },
    'POST /campaigns/:id/streamers': (id, body: ImportInput) => importRows(find(db.campaigns, id, 'Campaign'), body),
    'GET /campaigns/:id/enrollments': (id): EnrollmentRow[] => {
      const { id: campaignId } = find(db.campaigns, id, 'Campaign');
      return db.enrollments
        .filter((e) => e.campaign_id === campaignId)
        .map((e) => {
          const { name, email, discord_id, discord_handle } = find(db.streamers, String(e.streamer_id), 'Streamer');
          const messages = db.messages.filter((m) => m.enrollment_id === e.id);
          return {
            ...e,
            name,
            email,
            discord_id,
            discord_handle,
            last_reply_at: lastMessage(messages, 'in'),
            sent_count: messages.filter((m) => m.direction === 'out' && m.status === 'sent').length,
          };
        });
    },

    'POST /campaigns/:id/draft': (id, body: { description?: string }): Sequence => {
      find(db.campaigns, id, 'Campaign');
      const description = text(body.description);
      if (description.length < 10 || description.length > 4000)
        throw invalid('Describe the workflow in 10 to 4,000 characters.');
      // Always the same draft: the real one is written by the AI.
      return {
        steps: [
          {
            id: 's1',
            type: 'message',
            channel: 'discord',
            body: 'Hi {{first_name}}! Would you be up for a quick intro call?',
          },
          { id: 's2', type: 'wait', days: 2 },
          {
            id: 's3',
            type: 'branch',
            routes: { interested: 's4', question: 's6', not_interested: 'end', no_reply: 's5', other: 's6' },
          },
          {
            id: 's4',
            type: 'message',
            channel: 'discord',
            body: 'Great! Pick a time here: {{goal_link}}',
            next: 'end',
          },
          {
            id: 's5',
            type: 'message',
            channel: 'email',
            subject: 'Quick intro call?',
            body: 'Hi {{first_name}}, we messaged you on Discord about {{campaign}}. You can book here: {{goal_link}}',
            next: 'end',
          },
          { id: 's6', type: 'update_status', status: 'needs_human', next: 'end' },
        ],
      };
    },

    'GET /workflows': () => db.campaigns.toSorted(newest).map(workflowRow),
    'GET /campaigns/:id/workflow': (id) => workflow(find(db.campaigns, id, 'Campaign')),
    'PUT /campaigns/:id/workflow': (id, body: WorkflowInput) => {
      const record = find(db.campaigns, id, 'Campaign');
      if (body.edited_at !== undefined && body.edited_at !== record.edited_at)
        throw new Failure(409, 'CONFLICT', 'Someone else changed this workflow while you were editing it.');
      if (!Array.isArray(body.steps) || body.steps.length > MAX_STEPS)
        throw invalid(`A workflow can have up to ${MAX_STEPS} steps.`);
      record.draft = { steps: body.steps };
      record.edited_at = now();
      return workflow(record);
    },
    'POST /campaigns/:id/workflow/publish': (id) => {
      const record = find(db.campaigns, id, 'Campaign');
      const draft = openInEditor(record.draft);
      const problems = findProblems(draft);
      if (problems.length) throw invalid(problems.map((p) => p.message).join('\n'));
      record.draft = record.sequence = inOrder(draft);
      record.published_at = now();
      for (const e of db.enrollments) {
        if (e.campaign_id !== record.id || e.status !== 'active' || !e.step_id) continue;
        if (record.sequence.steps.some((s) => s.id === e.step_id)) continue;
        e.status = 'needs_human';
        e.step_id = null;
        e.next_run_at = null;
        addEvent(e, 'Paused for a person: their step was removed from the workflow');
      }
      return workflow(record);
    },

    'GET /campaigns/:id/onboarding': (id): OnboardingSetup =>
      find(db.campaigns, id, 'Campaign').onboarding ?? starterSetup,
    'PUT /campaigns/:id/onboarding': (id, body: OnboardingSetup) => {
      const record = find(db.campaigns, id, 'Campaign');
      const call = body.call && sampleCalls.find((c) => c.id === body.call?.id);
      if (body.call && !call) throw invalid('That meeting is no longer in Calendly. Choose another one.');
      const problems = setupProblems(body);
      if (problems.length) throw invalid(problems.join('\n'));
      record.onboarding = { ...body, call };
      return record.onboarding;
    },
    'GET /calendly/event-types': () => sampleCalls,
    'GET /onboardings': () =>
      db.enrollments
        .filter(hasOnboarding)
        .map(onboarding)
        .map(({ link: _link, answers: _answers, call: _call, documents: _files, signature: _signature, ...row }) => row)
        .sort((a, b) => ((b.submitted_at ?? b.invited_at ?? '') > (a.submitted_at ?? a.invited_at ?? '') ? 1 : -1)),
    'GET /enrollments/:id/onboarding': (id) => onboarding(find(db.enrollments, id, 'Onboarding')),
    'POST /enrollments/:id/onboarding/link': (id) => {
      const e = find(db.enrollments, id, 'Onboarding');
      onboarding(e);
      const link = {
        token: `sample-${e.id}-${Date.now()}`,
        expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      };
      const existing = onboardingOf(e);
      if (existing) Object.assign(existing, link);
      else
        db.onboardings.push({
          enrollment_id: e.id,
          ...link,
          created_at: now(),
          form_at: null,
          answers: null,
          call: null,
          documents: [],
          signature: null,
        });
      addEvent(e, `Onboarding link made by ${currentUser().name}`);
      return onboarding(e);
    },
    'DELETE /enrollments/:id/onboarding/link': (id) => {
      const o = onboardingOf(find(db.enrollments, id, 'Onboarding'));
      if (o) o.token = null;
      return ok;
    },
    'GET /enrollments/:id/onboarding/agreement': () => {
      throw noFiles();
    },
    'GET /documents/:id': () => {
      throw noFiles();
    },
    'DELETE /documents/:id': (id) => {
      const o = db.onboardings.find((row) => row.documents.some((d) => d.id === Number(id)));
      if (!o) throw missing('Document');
      o.documents = o.documents.filter((d) => d.id !== Number(id));
      return ok;
    },

    'GET /executions': (): ExecutionRow[] =>
      db.enrollments
        .filter(started)
        .map(execution)
        .map(({ history: _history, error_detail: _detail, ...row }) => row)
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
    'GET /executions/:id': (id) => execution(find(db.enrollments, id, 'Execution')),

    'GET /streamers': () => db.streamers.map(streamerRow),
    'GET /streamers/:id': (id) => streamerDetail(find(db.streamers, id, 'Streamer')),
    'PATCH /streamers/:id': (id, body: UpdateStreamerInput) => {
      const s = find(db.streamers, id, 'Streamer');
      const name = body.name === undefined ? s.name : text(body.name);
      const email = body.email === undefined ? s.email : text(body.email).toLowerCase() || null;
      const discord = body.discord === undefined ? s : discordFields(text(body.discord));
      if (!name) throw invalid('Enter a name.');
      if (!email && !discord.discord_id && !discord.discord_handle)
        throw invalid('Keep an email or a Discord name, so this streamer can be contacted.');
      if (email && db.streamers.some((other) => other !== s && other.email === email))
        throw new Failure(409, 'CONFLICT', 'Another streamer already uses that email.');
      s.name = name;
      s.email = email;
      s.discord_id = discord.discord_id;
      s.discord_handle = discord.discord_handle;
      if (body.notes !== undefined) s.notes = text(body.notes);
      return streamerDetail(s);
    },
    'POST /streamers/:id/comments': (id, body: CommentInput) => {
      const s = find(db.streamers, id, 'Streamer');
      const comment = text(body.body);
      if (!comment) throw invalid('Write a comment first.');
      const record = {
        id: nextId(db.comments),
        streamer_id: s.id,
        author: person(currentUser()),
        body: comment,
        created_at: now(),
      };
      db.comments.push(record);
      return record;
    },

    'POST /enrollments/:id/complete': (id) => {
      const e = find(db.enrollments, id, 'Streamer');
      e.status = 'completed';
      e.next_run_at = null;
      addEvent(e, `Goal reached: marked by ${currentUser().name}`);
      return ok;
    },
    'POST /enrollments/:id/stop': (id) => {
      const e = find(db.enrollments, id, 'Streamer');
      e.status = 'stopped';
      e.next_run_at = null;
      addEvent(e, `Stopped by ${currentUser().name}`);
      return ok;
    },
    'POST /enrollments/:id/resume': (id, body: ResumeInput) => {
      const e = find(db.enrollments, id, 'Streamer');
      const { steps } = find(db.campaigns, String(e.campaign_id), 'Campaign').sequence;
      const step = steps.find((s) => s.id === (body?.step_id ?? e.step_id ?? firstStep({ steps })?.id));
      if (!step) throw invalid('Pick a step to continue from');
      e.status = 'active';
      e.step_id = step.id;
      e.next_run_at = now();
      addEvent(e, `Resumed by ${currentUser().name}`);
      return ok;
    },
    'POST /enrollments/:id/reply': (id, body: ReplyInput) => {
      const e = find(db.enrollments, id, 'Streamer');
      const s = find(db.streamers, String(e.streamer_id), 'Streamer');
      const message = text(body.body);
      if (!message) throw invalid('Write a message first.');
      const reachable = body.channel === 'email' ? s.email : (s.discord_id ?? s.discord_handle);
      if (!reachable)
        throw new Failure(
          502,
          'CHANNEL_ERROR',
          `Couldn't send: ${s.name} has no ${body.channel === 'email' ? 'email' : 'Discord'} on file.`,
        );
      for (const m of db.messages) if (m.enrollment_id === e.id && m.direction === 'in') m.handled = true;
      db.messages.push({
        id: nextId(db.messages),
        enrollment_id: e.id,
        streamer_id: s.id,
        channel: body.channel,
        direction: 'out',
        status: 'sent',
        step_id: null,
        subject: body.channel === 'email' ? text(body.subject) || 'Re: your message' : null,
        body: message,
        intent: null,
        summary: null,
        handled: false,
        sent_by: currentUser().id,
        created_at: now(),
      });
      e.updated_at = now();
      return ok;
    },

    'GET /inbox': (_id, _body, query): InboxItem[] =>
      db.messages
        .filter((m) => m.direction === 'in' && (query.get('all') || !m.handled))
        .filter((m) => {
          const e = db.enrollments.find((row) => row.id === m.enrollment_id);
          const c = db.campaigns.find((row) => row.id === e?.campaign_id);
          return !query.has('mine') || c?.owner_id === currentUser().id;
        })
        .sort(newest)
        .slice(0, 200)
        .map((m) => {
          const e = db.enrollments.find((row) => row.id === m.enrollment_id);
          const c = db.campaigns.find((row) => row.id === e?.campaign_id);
          return {
            ...m,
            name: find(db.streamers, String(m.streamer_id), 'Streamer').name,
            enrollment_status: e?.status ?? null,
            campaign_name: c?.name ?? null,
            campaign_id: c?.id ?? null,
          };
        }),
    'POST /messages/:id/handled': (id) => {
      find(db.messages, id, 'Message').handled = true;
      return ok;
    },
  };

  /** `url` is relative to /api, e.g. "/inbox?all=1". */
  return function handle(method: string, url: string, body?: unknown): Result {
    const { pathname, searchParams } = new URL(url, 'http://mock');
    try {
      if (method === 'POST' && pathname === '/auth/login') {
        const email = text((body as { email?: unknown } | undefined)?.email).toLowerCase();
        user = db.users.find((u) => u.email === email) ?? null;
        if (!user) throw new Failure(401, 'UNAUTHENTICATED', 'Wrong email or password');
        return { status: 200, body: user };
      }
      const [, token, action, field] = pathname.match(/^\/portal\/([^/]+)(?:\/(\w+)(?:\/(\w+))?)?$/) ?? [];
      if (token) return { status: 200, body: portal(method, token, action, field, body ?? {}) };
      currentUser();
      const id = pathname.match(/\/(\d+)(?=\/|$)/)?.[1];
      const route = routes[`${method} ${pathname.replace(/\/\d+(?=\/|$)/, '/:id')}`];
      if (!route) throw new Failure(501, 'NOT_IMPLEMENTED', 'Not built yet');
      return { status: 200, body: route(id, (body ?? {}) as never, searchParams) };
    } catch (e) {
      if (!(e instanceof Failure)) throw e;
      return { status: e.status, body: { error: { code: e.code, message: e.message, details: e.details } } };
    }
  };
}
