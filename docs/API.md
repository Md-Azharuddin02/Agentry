# Agentry — API Contract (v1)

REST over HTTPS, JSON bodies (`Content-Type: application/json`). The browser calls the API **same-origin** through the Cloudflare Pages proxy (`https://<app>/api/...`); the API itself is served by Express on Render.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the domain model and flows.

## Conventions

| Topic      | Rule                                                                                                                                                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Base paths | `/api/*` (authenticated app API), `/hooks/*` (inbound webhooks, token-authenticated), `/health`                                                                                                                                                              |
| Auth       | Session cookie `agentry_session` (httpOnly, `SameSite=Lax`, `Secure`), set by `POST /api/auth/login`. All `/api/*` routes except login require it                                                                                                            |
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
| 501  | Endpoint not built yet (scaffold stage only)                     |
| 500  | Unexpected server error (generic message; details in logs)       |

## Shared types

```ts
type CampaignStatus = 'draft' | 'active' | 'paused';
type EnrollmentStatus = 'active' | 'completed' | 'stopped' | 'needs_human' | 'ended' | 'failed';
type Channel = 'discord' | 'email';
type Intent = 'interested' | 'not_interested' | 'question' | 'goal_done' | 'out_of_office' | 'other';
type Route = 'interested' | 'question' | 'not_interested' | 'no_reply' | 'other';
type Target = string /* a later step id */ | 'end';

type Step =
  | { id: string; type: 'message'; channel: Channel; subject?: string; body: string; next?: Target } // body 1–4000 chars
  | { id: string; type: 'wait'; days: number; next?: Target } // 0.01–60
  | { id: string; type: 'branch'; routes: Record<Route, Target> }
  | { id: string; type: 'stop' };

type Sequence = { steps: Step[] }; // ≤ 50 steps; refs must exist and point forward; ≥ 1 message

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

Template variables usable in `subject`/`body`: `{{first_name}}`, `{{name}}`, `{{goal_link}}`, `{{campaign}}`.

---

## Auth

### `POST /api/auth/login`

```json
// request
{ "email": "sam@agency.com", "password": "••••••••" }
// 200 — also sets the session cookie
{ "id": 1, "email": "sam@agency.com", "name": "Sam" }
```
401 `Wrong email or password`.

### `POST /api/auth/logout` → `{ "ok": true }` (clears cookie, deletes session)

### `GET /api/auth/me` → `{ id, email, name }` · 401 if not signed in

## Team

### `GET /api/users` → `[{ id, email, name, created_at }]`

### `POST /api/users`

```json
{ "name": "Alex", "email": "alex@agency.com", "password": "min 8 chars" }
```
→ `{ id, email, name }` · 400 `That email already has an account`

## System

### `GET /api/status`

What's connected — drives the setup banner and Team → Connections.

```json
{
  "channels": {
    "discord": { "enabled": true, "connected": true, "error": null },
    "email": { "enabled": true, "receiving": true, "connected": true, "error": null }
  },
  "ai": true
}
```

### `GET /health` (no auth)

`200 { "status": "ok", "db": true, "version": "<git commit sha>" }` · `503` with `"status": "degraded"` when the database is unreachable. Used by Render's health check, the keep-alive cron, and CI to confirm a deploy is live (`version` = deployed commit). Channel details are not exposed here; see `/api/status`.

## Campaigns

### `GET /api/campaigns`

→ `[{ id, name, goal, status, created_at, ...Counts }]`, newest first.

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

Any subset of `{ name, goal, goal_link, sequence }`.

- `sequence` is validated with the plan rules; 400 lists every problem, e.g.
  `{ "error": { "code": "VALIDATION_ERROR", "message": "Step 3 can only jump forward\nAdd at least one message" } }`.
- Side effect: enrollments on a step that no longer exists → `needs_human`.

→ updated `Campaign`.

### `DELETE /api/campaigns/:id` → `{ "ok": true }` (cascades enrollments, messages, events; streamers kept)

### `POST /api/campaigns/:id/launch`

Validates the plan and that every channel it uses is configured, places not-yet-started streamers on step 1, sets status `active`.
→ `Campaign` · 400 e.g. `The plan sends Discord messages, but the Discord bot is not set up yet`.

### `POST /api/campaigns/:id/pause` → `Campaign` (status `paused`; engine stops claiming its enrollments; replies are still recorded)

Resuming a paused campaign = `POST /launch` again.

### `POST /api/campaigns/:id/draft` — describe-it

```json
{ "description": "Discord DM first. Wait 2 days. If no reply, email. If they say yes, send the booking link." }
```
`description` 10–4000 chars. → `Sequence` (**not saved**; the UI loads it into the builder and the user saves with `PATCH`).
422 `The AI couldn't draft that. Try rewording it.` · 503 when no AI key is configured. Typical latency 10–30 s.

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
→ `{ ok: true }` · 502 `Couldn't send: <reason>`.

## Inbox

### `GET /api/inbox?all=1`

Inbound messages, newest first, max 200. Without `all`, only unhandled ones (the badge count).
→ `[Message & { name, enrollment_status, campaign_name, campaign_id }]`

### `POST /api/messages/:id/handled` → `{ ok: true }`

## Webhooks

### `POST /hooks/goal/:token?source=cal.com`

No session; the per-campaign `webhook_token` authenticates. Body: **any JSON**. Every string in the payload is matched against the emails and Discord ids of streamers in that campaign; matches move to `completed` with an event "Goal reached: confirmed by cal.com".

Cal.com example (`BOOKING_CREATED`):

```json
{ "triggerEvent": "BOOKING_CREATED", "payload": { "attendees": [{ "email": "ana@example.com", "name": "Ana" }] } }
```
→ `200 { "matched": 1 }` · `404 { "error": { "code": "NOT_FOUND", "message": "Unknown webhook" } }`. Always 200 for a known token, even with 0 matches, so providers don't retry forever.

---

## Internal contracts

### Channel adapter

```ts
interface ChannelAdapter {
  status: { enabled: boolean; connected: boolean; error: string | null };
  start(onInbound: (msg: InboundMessage) => Promise<void>): Promise<void>;
  send(
    streamer: Streamer,
    msg: { subject?: string; body: string; inReplyTo?: string },
  ): Promise<string /* external id */>;
  // throws Error & { permanent: true } when retrying can't help (no address, DMs closed)
}

type InboundMessage = {
  channel: Channel;
  body: string;
  externalId: string;
  email?: string;
  discordId?: string;
  subject?: string;
  inReplyTo?: string | null;
};
```

### AI service

```ts
draftSequence({ description, campaign }): Promise<Sequence>          // validated; throws {status: 422|503}
classifyReply({ text, goal, lastOutbound }): Promise<{ intent: Intent; summary: string }>  // never throws; falls back to keyword rules
```

## Versioning

v1 is consumed only by the bundled SPA, deployed together. Breaking changes before external consumers exist are made in lockstep; if a third party (e.g. Zapier app) is added, introduce `/api/v2` and keep `/hooks/goal` stable.
