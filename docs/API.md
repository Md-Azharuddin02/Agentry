# Agentry — API Contract (v1)

REST over HTTPS, JSON bodies (`Content-Type: application/json`). The browser calls the API **same-origin** through the Cloudflare Pages proxy (`https://<app>/api/...`); the API itself is served by Express on Render.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the domain model and flows.

## Conventions

| Topic      | Rule                                                                                                                                                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Base paths | `/api/*` (authenticated app API), `/hooks/*` (inbound webhooks, token-authenticated), `/health`                                                                                                                                                              |
| Auth       | Session cookie `agentry_session` (httpOnly, `SameSite=Lax`, `Secure`), set by `POST /api/auth/login`. All `/api/*` routes except login and `/api/portal/*` require it                                                                                        |
| IDs        | Integers for rows; plan step ids are short strings (`"s1"`)                                                                                                                                                                                                  |
| Time       | ISO-8601 UTC strings                                                                                                                                                                                                                                         |
| Validation | Request bodies validated against the schemas below; unknown fields ignored                                                                                                                                                                                   |
| Errors     | Non-2xx responses always have `{ "error": { "code": ErrorCode, "message": string, "details"?: unknown } }`. `code` is machine-readable (see `ErrorCode` in `Shared/src/index.ts`); `message` is written for a non-technical user so the UI can show it as-is |
| Pagination | Not needed in v1 (lists are bounded: ≤ 2,000 enrollments per campaign, inbox capped at 200)                                                                                                                                                                  |

### Status codes

| Code | Meaning                                                          |
| ---- | ---------------------------------------------------------------- |
| 200  | OK                                                               |
| 400  | Validation failed (message lists what's wrong)                   |
| 401  | Not signed in / session expired → UI returns to login            |
| 404  | Resource not found                                               |
| 409  | Conflict (e.g. email already has an account)                     |
| 422  | AI draft could not be produced or failed validation              |
| 502  | A channel or provider rejected the send                          |
| 503  | Feature unavailable because it isn't configured (e.g. no AI key) |
| 429  | Too many sign-in tries (10 per email and address in 15 minutes)  |
| 500  | Unexpected server error (generic message; details in logs)       |

## Shared types

```ts
type CampaignStatus = 'draft' | 'active' | 'paused';
type EnrollmentStatus = 'active' | 'completed' | 'stopped' | 'needs_human' | 'ended' | 'failed';
type Channel = 'discord' | 'email';
type Intent = 'interested' | 'not_interested' | 'question' | 'goal_done' | 'out_of_office' | 'other';
type Route = 'interested' | 'question' | 'not_interested' | 'no_reply' | 'other';
type Target = string; // id of the step to go to; 'end' only in AI drafts
type Check = 'replied' | 'has_discord' | 'has_email' | 'form_submitted' | 'call_booked' | 'documents_done';

// A missing target is an unfinished connection: allowed in a draft, refused on publish.
type Step = { id: string; position?: { x: number; y: number } } & (
  | { type: 'trigger'; next?: Target }
  | { type: 'message'; channel: Channel; subject?: string; body: string; next?: Target } // body 1–4000 chars
  | { type: 'wait'; days: number; next?: Target } // 0.01–60
  | { type: 'branch'; routes: Partial<Record<Route, Target>> }
  | { type: 'condition'; check: Check; yes?: Target; no?: Target }
  | { type: 'check_goal'; yes?: Target; no?: Target }
  | { type: 'update_status'; status: 'needs_human' | 'completed' | 'stopped'; next?: Target }
  | { type: 'stop' }
);

type Sequence = { steps: Step[] }; // ≤ 50 steps; rules: findProblems() in Shared/src/workflow.ts

type Counts = { total: number; completed: number; in_progress: number; needs_human: number; dropped: number };

type Campaign = {
  id: number;
  name: string;
  goal: string;
  goal_link: string;
  status: CampaignStatus;
  sequence: Sequence;
  webhook_token: string;
  created_at: string;
} & Counts;

type Message = {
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
  sent_by: number | null; // user id when a teammate wrote it, null when automated
  created_at: string;
};
```

Template variables usable in `subject`/`body`: `{{first_name}}`, `{{name}}`, `{{goal_link}}`, `{{campaign}}`, `{{onboarding_link}}` (the streamer's private onboarding page).

---

## Auth

### `POST /api/auth/login`

```json
// request
{ "email": "sam@agency.com", "password": "••••••••" }
// 200 — also sets the session cookie
{ "id": 1, "email": "sam@agency.com", "name": "Sam", "role": "admin" }
```
401 `Wrong email or password`.

### `POST /api/auth/logout` → `{ "ok": true }` (clears cookie, deletes session)

### `PUT /api/auth/password` `{ "current": "…", "password": "min 8 chars" }` → `{ "ok": true }`

Ends your other sessions and keeps this one. 400 `Your current password is wrong.` · 429 after 10 wrong tries in 15 minutes.

### `GET /api/auth/me` → `{ id, email, name, role, organization }` · 401 if not signed in

`organization` is its name. `role`: `admin | member`.

## Team

Admin only, except `GET /api/users`; members get 403 `FORBIDDEN`. **The backend must enforce this:** the UI only hides the controls. Nobody can change their own role or remove themselves, so an admin always remains.

### `GET /api/users` → `[{ id, email, name, role }]`

### `POST /api/users`

```json
{ "name": "Alex", "email": "alex@agency.com", "password": "min 8 chars", "role": "member" }
```
→ `{ id, email, name, role }` · 400 `That email already has an account`. No email is sent; the admin passes on the password.

### `PATCH /api/users/:id` `{ "role": "admin" }` → `User`

### `PUT /api/users/:id/password` `{ "password": "min 8 chars" }` → `{ "ok": true }`

For a teammate who is locked out. Ends all their sessions. Not for yourself: use `PUT /api/auth/password`.

### `DELETE /api/users/:id` → `{ "ok": true }`

Ends their sessions right away. Their messages and comments keep their name; their campaigns are left without an owner.

## Organization and notifications

- `GET /api/organization` → `{ name, timezone }`. `PATCH` takes any subset, admin only. `timezone` is an IANA name.
- `GET /api/notifications` and `PUT /api/notifications` → `{ needs_reply, failures, connections, calls, daily_summary }`, all booleans, for the signed-in user. Which emails Agentry sends them; the daily summary goes out at 9:00 in the organization's time zone.

## System

### `GET /api/status`

What's connected — drives the setup banner and Settings → Connections. Never includes secrets.

```json
{
  "channels": {
    "discord": { "enabled": true, "connected": true, "error": null },
    "email": { "enabled": true, "receiving": true, "connected": true, "error": null }
  },
  "ai": { "enabled": true, "reads_replies": false },
  "calendly": { "enabled": true, "connected": true, "live": true, "error": null },
  "files": { "used": 42000000, "limit": 524288000 }
}
```

`calendly.live`: Calendly tells us about changes as they happen. Without it, moved and cancelled calls are noticed just before a reminder. `files`: room taken by streamers' documents, in bytes.

### `GET /health` (no auth)

`200 { "status": "ok", "db": true, "version": "<git commit sha>" }` · `503` with `"status": "degraded"` when the database is unreachable. Used by Render's health check, the keep-alive cron, and CI to confirm a deploy is live (`version` = deployed commit). Channel details are not exposed here; see `/api/status`.

## Campaigns

### `GET /api/campaigns`

→ `CampaignRow[]`: `[{ id, name, goal, status, created_at, owner: { id, name } | null, channels: Channel[], last_activity_at, ...Counts }]`, newest first. `Campaign` includes these fields too.

### `POST /api/campaigns`

```json
{
  "name": "Starfall launch — Twitch partners",
  "goal": "Intro call booked",
  "goal_link": "https://cal.com/agency/intro"
}
```
`name` required (1–120); `goal` ≤ 500; `goal_link` empty or a full URL. → `Campaign` (status `draft`, empty plan).

### `GET /api/campaigns/:id` → `Campaign` · 404

### `PATCH /api/campaigns/:id`

Any subset of `{ name, goal, goal_link, owner_id }`. New campaigns are owned by their creator. The workflow is changed through the endpoints below.

→ updated `Campaign`.

### `DELETE /api/campaigns/:id` → `{ "ok": true }` (cascades enrollments, messages, events; streamers kept)

### `POST /api/campaigns/:id/launch`

Needs a published workflow. Checks that every channel it uses is configured, places not-yet-started streamers on step 1, sets status `active`. Refused while the workflow uses `{{onboarding_link}}` and onboarding is off.
→ `Campaign` · 400 e.g. `The plan sends Discord messages, but the Discord bot is not set up yet`.

### `POST /api/campaigns/:id/pause` → `Campaign` (status `paused`; engine stops claiming its enrollments; replies are still recorded)

Resuming a paused campaign = `POST /launch` again.

### `POST /api/campaigns/:id/draft` — describe-it

```json
{ "description": "Discord DM first. Wait 2 days. If no reply, email. If they say yes, send the booking link." }
```
`description` 10–4000 chars. → `Sequence` (**not saved**; the UI loads it into the workflow editor, which saves it as the draft).
422 `The AI couldn't draft that. Try rewording it.` · 429 when Gemini's limit is reached · 503 when no AI key is configured or Gemini isn't answering. Gives up after 90 s. A weak first draft is sent back to Gemini once within that time.

## Streamers & enrollments

### `POST /api/campaigns/:id/streamers` — import

```json
{
  "rows": [
    { "name": "Ana Plays", "email": "ana@example.com", "discord": "anaplays", "notes": "Speedrunner" },
    { "name": "NightOwlTV", "discord": "123456789012345678" }
  ]
}
```

- 1–2,000 rows. Each row needs `name` and at least one of `email` / `discord`.
- `discord` is a username (resolved against the agency server at send time) or a 17–20 digit user id.
- Streamers are de-duplicated across campaigns by email, Discord id or handle; existing records are enriched, not overwritten.
- If the campaign is active, new enrollments start immediately.

```json
// 200
{ "added": 2, "skipped": ["Row 3 (Bad Row): needs an email or Discord", "Riko is already in this campaign"] }
```

### `GET /api/campaigns/:id/enrollments` — scoreboard rows

```json
[
  {
    "id": 12,
    "status": "active",
    "step_id": "s2",
    "next_run_at": "2026-12-24T10:00:00Z",
    "updated_at": "…",
    "streamer_id": 7,
    "name": "Ana Plays",
    "email": "ana@example.com",
    "discord_id": null,
    "discord_handle": "anaplays",
    "last_reply_at": null,
    "sent_count": 1
  }
]
```

### `GET /api/enrollments/:id` — one streamer in one campaign

→ enrollment fields + streamer (`name, email, discord_id, discord_handle, notes`) + `campaign_name`, `sequence`, `messages: Message[]` (chronological), `events: [{ id, text, created_at }]`.

### `POST /api/enrollments/:id/complete` → `{ ok: true }` — mark goal reached by hand

### `POST /api/enrollments/:id/stop` → `{ ok: true }` — stop chasing

### `POST /api/enrollments/:id/resume`

```json
{ "step_id": "s3" }   // optional; defaults to the current step, else step 1
```
Sets `active`, runs the chosen step now. 400 `Pick a step to continue from` for an unknown step.

### `POST /api/enrollments/:id/reply` — teammate replies by hand

```json
{
  "channel": "email",
  "body": "Great — any time this week works.",
  "subject": "optional; defaults to Re: <last subject>"
}
```
Sends on the channel (emails threaded), records the message with `sent_by`, marks this enrollment's inbound messages handled. Does **not** resume the plan.
→ `{ ok: true }` · 409 for an email to someone who unsubscribed · 502 `Couldn't send: <reason>`.

## Onboarding (team)

Types: `OnboardingSetup`, `FormField`, `OnboardingRow`, `OnboardingDetail` in `Shared/src/index.ts`. The rules for questions and answers are in `Shared/src/onboarding.ts`; the API and the pages run the same ones.

`status` is worked out from what the streamer has done, never stored: `not_invited` (no link yet), `pending` (link made, form not sent), `form_submitted` (call still to book), `call_booked` (the call is still to come), `documents_pending` (files to send or the agreement to sign), `completed` (every part done, and the call is over).

### `GET /api/campaigns/:id/onboarding` → `OnboardingSetup` · 404

A campaign that never saved one gets the starter form, turned off.

### `PUT /api/campaigns/:id/onboarding` `OnboardingSetup` → `OnboardingSetup`

Replaces the whole setup. Up to 40 questions. Answers already sent keep the wording they were given. 400 lists every problem.

`documents` asks for up to 10 files, at least one of them required. `agreement` is a title and plain text, up to 50,000 characters. Leave either out for none. People who already signed keep the text they signed. When a part is removed, streamers who had only that left to do reach the goal at once.

`call: { id }` adds a Calendly meeting, from the list below; its name, length and link are read from Calendly, never from the request. Leave it out for no call. 502 when Calendly can't be reached and the meeting is a new choice.

### `GET /api/calendly/event-types` → `CallType[]`

The active meetings of the connected Calendly account, up to 100. 502 with the reason when it isn't connected or doesn't answer.

### `GET /api/onboardings` → `OnboardingRow[]`

Everyone in a campaign that has onboarding, latest activity first.

### `GET /api/enrollments/:id/onboarding` → `OnboardingDetail` · 404

Adds the current `link`, the `answers`, the `call` with where it takes place, the `documents` they sent and their `signature`.

### `GET /api/enrollments/:id/onboarding/agreement` → text file · 404

The signed text with its record: the sentence they agreed to, name, time, IP address, browser and SHA-256.

### `GET /api/documents/:id` → the file · 404

Always as a download.

### `DELETE /api/documents/:id` → `{ ok: true }` · 404

For good. The streamer can then send it again.

### `POST /api/enrollments/:id/onboarding/link` → `OnboardingDetail`

Makes a link that works for 30 days. An earlier link stops working at once. Not safe to retry blindly: each call makes a new link.

### `DELETE /api/enrollments/:id/onboarding/link` → `{ ok: true }`

Turns the link off. Repeating it changes nothing.

## Onboarding (streamer)

No session: the token in the address is the credential. Unknown, expired, replaced and turned-off links all get the same 404. Responses are never cached.

### `GET /api/portal/:token` → `Portal`

The organization, the streamer's first name, the page text, the questions, when the form was sent, the `call`, the `documents` and the `agreement`. Never the answers, the files, the campaign's name or the call's join link.

`call` is null when the campaign has none. `booking_url` is Calendly's page, given once the form is sent and while nothing is booked; `booked` has the time and the links to change it.

### `POST /api/portal/:token/form` `{ "answers": { "<field id>": "text" | ["choice"] } }` → `{ ok: true }`

- 400: `details.fields` holds a message per question id.
- Sent once. The same answers again → 200; different answers → 409.
- Reaches the goal the same way as `POST /hooks/goal/:token`: the streamer moves to the next `check_goal`, or `condition` on `form_submitted`, still ahead of them, or completes. Waiting reminders are not sent. With a call still to book, the goal waits for it.

### `POST /api/portal/:token/call` `{ "invitee": "<Calendly invitee URI>" }` → `{ ok: true }`

Sent by the page when Calendly says a time was booked. The booking itself is read from Calendly, and must carry this streamer's reference. 400 when it isn't theirs or isn't a Calendly address. Safe to repeat.

### `PUT /api/portal/:token/documents/:id` → `{ ok: true }`

The body is the file itself, up to 10 MB; `X-File-Name` holds its name, URI-encoded. PDF, JPG or PNG, decided by the contents, otherwise 400. The same file again → 200; a different one → 409, as is no room left. 404 when the campaign doesn't ask for it.

### `POST /api/portal/:token/agreement` `{ "version", "name", "agreed": true }` → `{ ok: true }`

`version` comes from `GET /api/portal/:token`. 409 when the text has changed since, or it was signed with another name. The same again → 200.

### `GET /api/portal/:token/agreement` → text file · 404

The streamer's own copy, without the IP address and browser.

---

## Dashboard and streamer profiles

The development sample API (`Frontend/mock/api.ts`) answers these the same way. Types: `Shared/src/index.ts`.

### `GET /api/dashboard?days=7|14|30&mine=1` → `Dashboard`

`{ active_campaigns, daily: DayActivity[], funnel: { contacted, replied, converted }, pending, started, failures: FailedExecution[] }`. Without a valid `days`: 7. With `mine`, everything counts only campaigns owned by the signed-in user.

- `daily`: messages sent, replies and goals reached per day, today last, in the organization's time zone.
- `funnel`: streamers messaged in the range, and how many of those replied and reached the goal in it.
- `started`: all outreach with at least one message sent. `pending`: the part still going with no reply. Neither depends on the range.
- `failures`: every `failed` enrollment with its error. Retry = `POST /api/enrollments/:id/resume`.

### `GET /api/streamers` → `StreamerRow[]`

Contact fields, `campaigns`, `last_contact_at`, `last_reply_at`, and `status` from the campaign with the latest activity (null when in none).

### `GET /api/streamers/:id` → `StreamerDetail` · 404

Contact fields, notes and `unsubscribed_at`, `participations` (one per campaign, latest activity first), `messages`, `events` and team `comments`.

### `PATCH /api/streamers/:id`

Any subset of `{ name, email, discord, notes }`. → `StreamerDetail` · 400 when neither an email nor Discord is left · 409 when another streamer has that email.

### `POST /api/streamers/:id/comments`

`{ "body": "…" }` → `Comment`. Internal: never sent to the streamer.

## Workflows and execution logs

A campaign has one workflow in two versions: the **draft** being edited and the **published** one that streamers follow (`Campaign.sequence`).

### `GET /api/workflows` → `WorkflowRow[]`

One per campaign: `{ campaign_id, name, campaign_status, steps, channels, published_at, has_changes, edited_at }`. `has_changes` ignores where steps sit on the canvas.

### `GET /api/campaigns/:id/workflow` → `WorkflowDetail`

`WorkflowRow` plus `{ goal_link, in_progress, draft }`. `in_progress`: active streamers on a step of the published version.

### `PUT /api/campaigns/:id/workflow`

Body: `Sequence` plus `edited_at` from the version the changes started from. Saves the draft; unfinished steps are fine. The editor calls it about a second after each change. 409 when someone else saved since. Without `edited_at` it replaces whatever is there.

### `POST /api/campaigns/:id/workflow/publish` → `WorkflowDetail`

Validates the draft and makes it the published version. 400 lists every problem, one per line. Streamers on a step that no longer exists → `needs_human`.

### `GET /api/executions` → `ExecutionRow[]`

One per enrollment that has started, latest first: status, streamer, campaign, current step, last channel, error, `next_run_at`, `updated_at`. Retry = `POST /api/enrollments/:id/resume` with `{}`.

### `GET /api/executions/:id` → `ExecutionDetail`

By enrollment id. Adds `error_detail` (the provider's own error text) and `history` (messages, replies and events, oldest first).

## Inbox

### `GET /api/inbox?all=1&mine=1`

Inbound messages, newest first, max 200. Without `all`, only unhandled ones (the badge count). With `mine`, only replies in campaigns the signed-in user owns.
→ `[Message & { name, enrollment_status, campaign_name, campaign_id }]`

### `POST /api/messages/:id/handled` → `{ ok: true }`

## Webhooks

### `POST /hooks/goal/:token?source=cal.com`

No session; the per-campaign `webhook_token` authenticates. Body: **any JSON**. Every string in the payload is matched against the emails and Discord ids of streamers in that campaign, and against the token our Cal.com links carry. Discord usernames count only as the answer to a question about Discord; matches are marked done with an event "Goal reached: confirmed by cal.com".

Cal.com example (`BOOKING_CREATED`):

```json
{ "triggerEvent": "BOOKING_CREATED", "payload": { "attendees": [{ "email": "ana@example.com", "name": "Ana" }] } }
```
→ `200 { "matched": 1 }` · `404 { "error": { "code": "NOT_FOUND", "message": "Unknown webhook" } }`. Always 200 for a known token, even with 0 matches, so providers don't retry forever. Cancelled and rejected Cal.com bookings match nobody.

A match completes the streamer, unless a `check_goal` step is still ahead of them: then they jump to that step, its Yes path runs, and they complete when it ends.

### `POST /hooks/calendly/:key`

For Calendly only; the API subscribes itself (`invitee.created`, `invitee.canceled`) when `CALENDLY_TOKEN` is set and `PUBLIC_URL` is https. The `Calendly-Webhook-Signature` header authenticates: HMAC-SHA256 of the raw body, at most 3 minutes old, otherwise 401. The body only says which booking changed: its details are then read from Calendly, so repeats and wrong order do no harm. → `200 { "ok": true }`, also for bookings that aren't from Agentry. A server error makes Calendly send it again.

### `GET /hooks/unsubscribe/:token` and `POST /hooks/unsubscribe/:token`

The link in every automated email. `GET` shows a page with a button; `POST` (that button, or a mail program's one-click unsubscribe) stops all outreach to the streamer and blocks later automated emails to them.

---

## Internal contracts

### Channel adapter

```ts
interface ChannelAdapter {
  status: { enabled: boolean; connected: boolean; error: string | null };
  start(onInbound: (msg: InboundMessage) => Promise<void>): Promise<void>;
  stop(): Promise<void>;
  send(
    streamer: Streamer,
    msg: { subject?: string; body: string; inReplyTo?: string; unsubscribeUrl?: string },
  ): Promise<string /* external id */>;
  // throws PermanentSendError when retrying can't help (no address, DMs closed)
}

type InboundMessage = {
  channel: Channel;
  body: string;
  externalId: string;
  email?: string;
  discordId?: string;
  discordHandle?: string;
  automatic?: boolean;
  subject?: string;
  inReplyTo?: string | null;
};
```

### AI service

```ts
draftSequence({ description, campaign }): Promise<Sequence>          // built with Gemini; 503 without GEMINI_API_KEY
classifyReply({ text, automatic }): { intent: Intent; summary: string }  // built: keyword rules (Backend/src/ai/keywords.ts)
```

## Versioning

v1 is consumed only by the bundled SPA, deployed together. Breaking changes before external consumers exist are made in lockstep; if a third party (e.g. Zapier app) is added, introduce `/api/v2` and keep `/hooks/goal` stable.
