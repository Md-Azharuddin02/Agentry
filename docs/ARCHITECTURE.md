# Agentry — Architecture

> Outreach "chaser" for a streamer talent agency. The team sets a **goal** for a group of streamers, defines (or describes) how to chase them over **Discord and email**, and the system keeps going with each streamer until the goal is met, they decline, or a human needs to step in.

Companion documents: [API contract](API.md) · [Technology choices](TECH-STACK.md) · [Execution plan](EXECUTION-PLAN.md)

---

## 1. Problem

For every campaign the agency contacts a few hundred streamers. Each one is at a different point: never heard of us, said yes but sent nothing, owes a signed form, said they'd book a call and didn't. Today this is tracked by hand in a spreadsheet while the team messages people on Discord and email, waits, and nudges again. It's slow and people slip through.

The product replaces the spreadsheet and the manual nudging with a system that **owns the follow-up for every streamer until a defined outcome**, while keeping humans in control of anything sensitive.

## 2. Requirements

### 2.1 Functional

| #   | Requirement                                                                                                                                       | From the brief                                                                                 |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| F1  | A campaign has a **goal** that is free-form per campaign (call booked, form filled, details sent, contract signed…). The engine is goal-agnostic. | "it can't be built around one kind"                                                            |
| F2  | Import a few hundred streamers per campaign by pasting from a spreadsheet or uploading CSV (name, email, Discord, notes).                         | "contact a few hundred streamers"                                                              |
| F3  | **Plan builder**: ordered steps of _send message_ (Discord/email), _wait_, _decide based on their reply_, _stop_.                                 | "Discord first, couple of days, then email, do something different depending on what they say" |
| F4  | **Describe-it mode**: plain-English description → AI drafts a plan → shown in the same builder to edit before saving. Never auto-launched.        | "describe it and have it set up for me, and then tweak it. I need both"                        |
| F5  | Real outbound messages and real inbound replies on Discord and email.                                                                             | "it has to be the real thing"                                                                  |
| F6  | Goal completion detected automatically (booking/form webhooks, AI reading a reply) and manually (one click).                                      | "keeps going with each one until that's done"                                                  |
| F7  | Shared inbox of replies, each classified (interested / no / question / done / auto-reply / other); anything needing a person is flagged.          | "do something different depending on what they say"                                            |
| F8  | Per-campaign scoreboard: who is where, who's done, who needs attention, who dropped off.                                                          | "keep score in a spreadsheet… people slip through"                                             |
| F9  | Team accounts (email + password), teammates can be added.                                                                                         | agency team                                                                                    |
| F10 | Pause / resume a campaign; stop / resume / mark-done a single streamer; reply by hand from the app.                                               | humans stay in control                                                                         |

**Out of scope (v1):** SMS (explicitly deferred; the channel layer leaves room for it), multi-tenant SaaS/billing, reporting exports.

**Added by the UI specification (Dec 2026):** free-form workflow canvas with draft and published versions, and condition, status-update and booking-check steps; campaign owner; internal team comments; execution logs with retry; notifications; organization settings; team permissions. Those already built in the UI have a proposed contract in [API.md](API.md); each still needs its schema and engine design. Until then the UI runs them on sample data, in development and on staging only.

### 2.2 Non-functional

| Quality                 | Target                                                                                                 | How it's met                                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Scale                   | ~10 concurrent campaigns × ~300 streamers × ~5 touches ≈ 15k messages/month, ~1k inbound replies/month | Single API instance + one Postgres; bottleneck is third-party rate limits, not compute                           |
| Reliability             | No streamer silently dropped; no double-sends; survives restarts and deploys                           | All schedule state in Postgres; DB-level idempotency; claim/lock with expiry                                     |
| Latency                 | Replies reflected within ~1 min; scheduled sends within ~15 s of due time                              | Engine tick 15 s; Discord replies real-time; email polled every 60 s                                             |
| Deliverability & safety | Never spam: respect channel rate limits, stop immediately on "no"                                      | Per-channel send pacing; global "not interested → stop" rule                                                     |
| Usability               | Non-technical team; must look good or they'll go back to the spreadsheet                               | Plain-language UI, no JSON/IDs, sensible defaults, every automated action visible & reversible                   |
| Security                | Secrets never reach the browser; webhooks authenticated; inputs validated                              | Server-side keys, httpOnly cookies, per-campaign unguessable webhook tokens, schema validation at every boundary |
| Cost                    | Demo runs entirely on free tiers (AI optional, pay-per-use)                                            | Neon free, Mailjet free (200/day), Gmail IMAP, Cloudflare Pages + Worker cron free, Render free                  |

### 2.3 Constraints

Node.js 24 + Express, React 19, a SQL database, pnpm, TypeScript throughout. Frontend on Cloudflare. Demo must use free services only. Backend on a self-hosted server (Render, chosen by the client). Email provider: Mailjet (free tier; Brevo at first). Booking tool: Cal.com. Discord server to be created; Gemini API key optional.

## 3. High-level design

```
                  ┌────────────────────────────────────────┐
  Team browser ──▶│ Cloudflare Pages                        │
                  │  React 19 SPA (static)                  │
                  │  Pages Function: /api/* and /hooks/* ───┼──┐ same-origin proxy
                  └────────────────────────────────────────┘  │ (first-party cookie, no CORS)
                                                               ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│ Render web service (free, Docker) — Node 24 / Express / TypeScript (1 process)│
│                                                                              │
│  HTTP layer ─── Auth · Campaigns · Streamers · Enrollments · Inbox · Webhooks │
│  AI service ─── Gemini: describe → plan draft; classify unclear reply         │
│  Engine ─────── 15 s tick: claim due enrollments (FOR UPDATE SKIP LOCKED),    │
│                 execute current step, schedule the next                       │
│  Channel layer  Discord adapter (gateway bot: send DM, receive DM)            │
│                 Email adapter  (SMTP send via Mailjet; IMAP poll of reply box)│
└──────────┬───────────────────────────────┬───────────────────────────────────┘
           │                               │
    ┌──────▼──────┐        ┌───────────────▼──────────────────────────────────┐
    │ Neon Postgres│        │ Discord API · Mailjet SMTP · Gmail IMAP ·         │
    │ state + queue│        │ Gemini API · Cal.com (inbound webhook)            │
    └─────────────┘        └──────────────────────────────────────────────────┘
```

### 3.1 Components

| Component            | Responsibility                                                        | Notes                                                                                    |
| -------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| SPA                  | All team UI: campaigns, plan builder, import, scoreboard, inbox, team | Static, served from Cloudflare edge                                                      |
| Pages Function proxy | Forwards `/api/*` and `/hooks/*` to the API                           | Makes the app single-origin: session cookie is first-party (Safari-safe), no CORS config |
| HTTP layer           | REST API, validation, auth                                            | Stateless apart from DB                                                                  |
| Engine               | Runs every plan step for every streamer                               | In-process loop; isolated module so it can move to a worker later                        |
| AI service           | Draft plans, classify replies                                         | Degrades to keyword rules if the AI is unavailable                                       |
| Channel adapters     | One interface (`send`, `start(onInbound)`) per channel                | Adding SMS = one new adapter                                                             |
| Postgres             | System of record **and** job queue                                    | No Redis                                                                                 |

### 3.2 Why one process and no queue broker

At ~15k sends/month, Postgres _is_ the queue: `UPDATE … WHERE id IN (SELECT … FOR UPDATE SKIP LOCKED)` gives durable, restart-safe claiming with a lock expiry. One store to run, back up and reason about is the right trade for a small team. The engine is a separate module with no HTTP coupling, so splitting it into a worker process later is a deployment change, not a rewrite (§8).

## 4. Domain model

```
users ─┐
       └─< sessions
campaigns ─< enrollments >─ streamers
               │
               ├─< messages  (out + in, both channels)
               └─< events    (human-readable audit trail)
```

- **Streamer** — a person, shared across campaigns (deduplicated on email / Discord id / Discord handle).
- **Campaign** — name, goal (free text), goal link (booking page/form), status `draft | active | paused`, the **plan** (JSON), and a secret webhook token.
- **Enrollment** — one streamer in one campaign: its own state machine and position in the plan. This is the unit the engine works on and the row on the scoreboard.
- **Message** — every outbound and inbound message with channel, external id (for threading/dedup), and for inbound the AI's intent + one-line summary + `handled` flag (drives the inbox).
- **Event** — append-only timeline shown to the team ("Sent email…", "Waiting 2 days", "Replied: sounds interested", "Stopped: they said no").

### 4.1 Schema (Postgres)

```sql
users(id PK, email UNIQUE, name, password_hash, created_at)
sessions(token PK, user_id FK, expires_at)

streamers(id PK, name, email UNIQUE NULL, discord_id UNIQUE NULL, discord_handle NULL, notes, created_at)

campaigns(id PK, name, goal, goal_link,
          status CHECK (draft|active|paused),
          sequence JSONB,               -- the plan, see §5
          webhook_token UNIQUE, created_at)

enrollments(id PK, campaign_id FK, streamer_id FK,
            status CHECK (active|completed|stopped|needs_human|ended|failed),
            step_id NULL, next_run_at NULL, locked_until NULL,
            last_intent NULL, attempts INT, updated_at,
            UNIQUE (campaign_id, streamer_id))
  INDEX (next_run_at) WHERE status='active'          -- the engine's queue

messages(id PK, enrollment_id FK NULL, streamer_id FK,
         channel CHECK (discord|email), direction CHECK (out|in),
         status CHECK (pending|sent|failed), step_id NULL,
         subject, body, external_id, intent, summary, handled BOOL, sent_by FK NULL, created_at)
  UNIQUE (enrollment_id, step_id) WHERE direction='out' AND step_id IS NOT NULL   -- one automated send per step
  INDEX (external_id)

events(id PK, enrollment_id FK, text, created_at)
```

`002_app.sql` adds roles, notification choices and `removed_at` to users; `owner_id`, `draft`, `published_at` and `edited_at` to campaigns; `goal_at`, `error` and `error_detail` to enrollments; unsubscribing to streamers; and the `organization` (one row) and `comments` tables. `003_onboarding.sql` adds `onboarding` (the form, JSON) to campaigns and the `onboardings` table: one row per enrollment with its link token, expiry, answers and when they were sent. `004_calls.sql` adds `calls` (bookings; at most one current per enrollment, enforced by an index) and `call_notices` (each confirmation and reminder, once per call, kind and side). `005_documents.sql` adds `documents` (the files themselves, one per enrollment and requested document) and `signatures` (one per enrollment, never changed). The migrations are the source of truth.

### 4.2 Enrollment state machine

```
            import
              │
              ▼            goal webhook / AI "done" / manual
  ┌────────► active ───────────────────────────────────────► completed
  │           │  │  └── reply "no" / manual stop ──────────► stopped
  │ resume    │  └───── reply is a question ───────────────► needs_human
  │           └──────── plan runs out ─────────────────────► ended  ("Plan finished")
  │                     unrecoverable error ───────────────► failed
  └──── needs_human / stopped / ended / failed  (team clicks Resume, picks a step)
```
`ended` stays matchable: a later booking webhook still moves it to `completed`.

## 5. The plan (sequence) model

A plan (called a **workflow** in the UI) is a set of steps stored as JSON on the campaign, each naming the steps it leads to. The editor draws it as a canvas; the AI produces the same structure, so "describe, then tweak" needs no conversion.

| Step            | Fields                                                                                                                                                 | Behaviour                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| `trigger`       | `next`                                                                                                                                                 | Where every streamer starts; exactly one                                       |
| `message`       | `channel` (discord/email), `subject` (email), `body` with `{{first_name}}`, `{{name}}`, `{{goal_link}}`, `{{campaign}}`, `{{onboarding_link}}`, `next` | Send, then continue                                                            |
| `wait`          | `days` (fractional allowed), `next`                                                                                                                    | Sleep; **a reply ends the wait early** when it is read before the next message |
| `branch`        | `routes`: `interested`, `question`, `not_interested`, `no_reply`, `other` → step id                                                                    | Route on the AI's reading of the latest reply since the last branch            |
| `condition`     | `check`: `replied`, `has_discord`, `has_email`, `form_submitted`, `call_booked`, `documents_done`; `yes`, `no`                                         | Route on a fact about the streamer                                             |
| `check_goal`    | `yes`, `no`                                                                                                                                            | Route on whether the booking or form has come in                               |
| `update_status` | `status`: `needs_human`, `completed`, `stopped`; `next` for `needs_human`                                                                              | Set the status. `needs_human` pauses until resumed; the others finish          |
| `stop`          | —                                                                                                                                                      | End the plan                                                                   |

Rules (checked on publish; drafts may be unfinished). `Shared/src/workflow.ts` implements them for the editor and the server:

- **No loops.** Every plan is therefore finite (no infinite nudging), and "one automated send per step" is a valid DB constraint.
- Every way out of a step is connected, every step can be reached, and there is at least one message.
- Editing never affects streamers until **publish**. Then streamers sitting on a deleted step move to `needs_human`.
- AI drafts may be a plain list without a trigger: steps run top to bottom unless `next` says otherwise, and `end` means stop. The editor makes these connections explicit when it opens one.

Example (an AI draft) — "Discord first, wait 2 days, then email; if they say yes send the booking link":

```json
{
  "steps": [
    { "id": "s1", "type": "message", "channel": "discord", "body": "Hey {{first_name}}! …" },
    { "id": "s2", "type": "wait", "days": 2 },
    {
      "id": "s3",
      "type": "branch",
      "routes": { "interested": "s4", "question": "s5", "not_interested": "end", "no_reply": "s5", "other": "s5" }
    },
    { "id": "s4", "type": "message", "channel": "discord", "body": "Amazing! Book here: {{goal_link}}", "next": "end" },
    { "id": "s5", "type": "message", "channel": "email", "subject": "Quick intro?", "body": "Hi {{first_name}}, …" }
  ]
}
```

## 6. Key flows

### 6.1 Engine tick (every 15 s)

1. Claim up to 25 due enrollments: `status='active' AND campaign active AND next_run_at <= now() AND lock expired`, `FOR UPDATE SKIP LOCKED`, set `locked_until = now()+5 min`.
2. For each, execute its current step:
   - **message** → render template → reserve the send row (`INSERT … ON CONFLICT DO NOTHING` on the unique index) → if already `sent`, just advance → else send via the channel → mark `sent` + store external id → advance.
   - **wait** (woken) → advance.
   - **branch** → read `last_intent` (null = no reply), clear it, advance along the route.
   - **stop / end** → `completed` when the goal was reached on the way, `needs_human` when the last thing they told us was a yes and two days have passed since our last message, else `ended`.
   - Channel not connected, or the daily email limit reached → wait and try again; this uses up no retries. A send that can't reach the mail server marks email as not connected until a check passes.
3. _Advance_ = set `step_id`; if the new step is a wait, `next_run_at = now + days`, else `now` (the loop drains immediately).

### 6.2 Inbound reply

1. Discord DM event or IMAP poll delivers `{channel, sender, body, external_id, in_reply_to}`.
2. Match streamer (Discord id / email). Unknown senders are ignored. Duplicate `external_id` ignored.
3. Match enrollment: by `In-Reply-To` → outbound message, else the streamer's most recently active enrollment.
4. Classify → `{intent, summary}`; store the message. Keyword rules settle plain answers; Gemini reads the rest when `AI_READ_REPLIES` is on (§7.3).
5. Apply global rules regardless of plan position:
   | Intent                 | Effect                                                                         |
   | ---------------------- | ------------------------------------------------------------------------------ |
   | `goal_done`            | → `completed`                                                                  |
   | `not_interested`       | → `stopped` (never contacted again in this campaign)                           |
   | `question`             | → `needs_human` (shows in Inbox; team replies, then resumes)                   |
   | `out_of_office`        | no change                                                                      |
   | `interested` / `other` | remember as `last_intent`; end a wait that leads to a branch, so it reacts now |

### 6.3 Goal webhook (Cal.com, Tally, Zapier, anything)

`POST /hooks/goal/{campaign_token}` with any JSON. The server walks the payload, collects every string, and completes enrollments in that campaign whose streamer email or Discord id appears, or whose Discord username is the answer to a question about Discord. Cal.com links in automated messages also carry the streamer's own token (`metadata[agentry]`), which comes back with the booking, so it is matched whatever email they book with. This works with Cal.com's `payload.attendees[].email` and any form tool without per-vendor code. The token is the credential.

### 6.4 Onboarding

1. A message with `{{onboarding_link}}` is about to go out, or a teammate makes a link by hand. The enrollment gets a random token, and the streamer a private address: `/welcome/<token>`. Each automated send renews its 30 days.
2. The streamer fills in the campaign's form. One `UPDATE … WHERE form_at IS NULL` decides the only submission, so a double click cannot send it twice.
3. The engine's `reachGoal` runs, as for a booking: the streamer jumps to the next step that asks about it, or completes. Reminders in between are never sent.
4. **Calls.** After the form, the page shows Calendly's own booking page in a frame. Its link carries a reference that comes back with the booking, so it is matched whatever email they book with. The page and Calendly's signed webhook both call `syncCall`, which reads the booking from Calendly and records what changed; duplicates and wrong order do no harm.
5. A cancelled call undoes the goal and hands the streamer to a person. They can book again from the same link.
6. `call_notices` holds what to send and when; the engine's loop sends it. Calendly emails the streamer's confirmation, so Agentry adds only a Discord one, plus reminders a day and an hour before on the channel last used. The campaign's owner gets emails. Before each reminder, Calendly is asked whether the call still stands.
7. **Documents and agreement** come last. Files go into Postgres, up to `FILES_LIMIT_MB` in all, checked under a lock. Signing stores the exact text, its SHA-256, the sentence agreed to, the typed name, time, IP address and browser. Together they are one part, `documents_done`.

The design and what comes next: [onboarding design](superpowers/specs/2026-12-23-onboarding-design.md).

### 6.5 Describe-it

Team types a description → `POST /campaigns/:id/draft` → Gemini returns a plan through **structured outputs** constrained to the step schema → the server validates it with the same rules as a manual save → returned to the builder **unsaved**. The human reviews, edits, publishes.

## 7. Cross-cutting concerns

### 7.1 Reliability & idempotency

- **No double sends:** unique `(enrollment_id, step_id)` for automated sends; retries reuse the reserved row. Residual window: a crash _between_ the provider accepting the message and the row being marked `sent` re-sends once on restart (at-least-once in that gap; documented, acceptable).
- **No lost streamers:** claims expire after 5 min, so a crashed tick is picked up again. Plans are finite and every terminal state is visible on the scoreboard.
- **Retries:** transient send failures back off 1 → 5 → 30 min. Permanent failures (no address, Discord DMs closed / not in server) skip the step with a visible note and the plan continues — e.g. falls through to the email step.
- **Inbound durability:** each email is stored once, by its Message-ID, and the mailbox position moves on only after that. After a restart the last 7 days are read again. Nothing in the mailbox is changed, and mail from people who aren't streamers is never downloaded. Discord doesn't deliver what was sent while the bot was offline, so on connecting it reads the last week of each conversation; automated Discord messages wait until that is done.
- Engine errors on one enrollment set it to `failed` with the reason; others continue.

### 7.2 Channel constraints (important for expectations)

- **Discord:** a bot can only DM users who **share a server with it** and allow DMs. The agency's community server is the path; streamers outside it are skipped on Discord and flagged. Automating a personal account ("self-bot") would breach Discord ToS and risk the agency's account — explicitly not done. Pacing ~1 DM / 1.5 s.
- **Email:** Mailjet free = 200 sends/day (6,000 a month) and **no inbound**. So outbound sets `Reply-To` to a mailbox the server reads over IMAP (e.g. Gmail + app password). Follow-ups are threaded with `In-Reply-To`/`References`. Sender address must be verified in Mailjet; a custom domain with SPF/DKIM is recommended before real volume.
- **200/day cap** ≈ 1 campaign's first email wave per day; the engine queues the rest naturally. Upgrade path noted in §8.

### 7.3 AI usage

- Model: Google Gemini (`gemini-helium`), called over HTTPS without an SDK; low thinking for replies, medium for drafting.
- Structured outputs for both calls, checked again on the server.
- **Drafting** sends the description, the agency's name, and the campaign's name, goal and which parts of onboarding it uses. Nothing about streamers, and not the goal link itself. A draft with weaknesses (a message right after a wait, both links, an "interested" that ends) goes back to Gemini once, so one draft can use two requests. It needs `GEMINI_API_KEY`; without it the builder still works.
- **Reply reading** also needs `AI_READ_REPLIES=true`, off by default. On Google's free tier, people at Google may read what is sent, and [its terms](https://ai.google.dev/gemini-api/terms) forbid sending personal information. Replies are personal, so turn it on only with a paid key.
- Keyword rules read every reply first. Only the ones they can't settle go to Gemini. If it fails, a person takes over.
- Replies are treated as data, never instructions, and can only affect the sender's own place in the workflow.
- Google allows only paid keys for apps used in the EEA, Switzerland or the UK.

### 7.4 Security

- Passwords: scrypt with per-user salt. Sessions: random 256-bit token (only its hash is stored), httpOnly, `SameSite=Lax`, `Secure` in production, 30-day expiry, server-side revocable.
- All API routes except login, webhooks and the onboarding portal require a session.
- Onboarding links hold a random 192-bit token that expires after 30 days and can be replaced or turned off. It is stored readable, because reminders repeat it; the page it opens never shows answers.
- Calendly's webhook is checked by signature (key derived from `CALENDLY_TOKEN`) and age, and booking details are only ever read from Calendly's API.
- Streamers' files: the link is checked before the body is read; the type comes from the contents; names are cleaned; they are only ever served to signed-in teammates, as downloads. They are not scanned for viruses.
- A signature shows that someone with the private link agreed to that exact text at that time. It doesn't verify identity. The IP address is passed on by our proxy; someone calling the API directly could fake it.
- Webhooks authenticated by a per-campaign 144-bit random token in the URL.
- Every request body validated with zod; SQL fully parameterised.
- Secrets only in Render environment variables; never shipped to the browser.
- First admin seeded from env on first boot only.
- Sign-in is limited to 10 tries per email and address in 15 minutes.
- Outside production, and on staging, only people in `TEST_RECIPIENTS` can be messaged.

### 7.5 Observability

- `GET /health` → DB reachability + each channel's connection state and last error.
- Structured logs to Render's log stream; engine errors include enrollment id.
- In-app: Settings → Connections shows channel status; per-streamer timeline shows every automated action and failure.

## 8. Trade-offs

| Decision       | Chosen                                                                                  | Alternative                           | Why / when to revisit                                                                                                                                  |
| -------------- | --------------------------------------------------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Job queue      | Postgres `SKIP LOCKED`                                                                  | Redis + BullMQ                        | One store; tiny volume. Revisit >~1M sends/month or multiple workers                                                                                   |
| Plan storage   | JSON on campaign                                                                        | Normalised step tables                | Builder and AI read/write one document; validation in code                                                                                             |
| Plan shape     | Ordered list, forward-only jumps                                                        | Free graph with loops                 | Non-technical users; guarantees termination; enables per-step idempotency                                                                              |
| Goal detection | Generic webhook + AI + manual                                                           | Per-vendor integrations               | Goal kind varies; any tool can post a webhook                                                                                                          |
| Email          | Mailjet SMTP + IMAP reply box                                                           | Postmark/Resend with inbound webhooks | Free tier; replies also visible in a real mailbox. Revisit for deliverability/volume                                                                   |
| Discord        | Official bot                                                                            | User-account automation               | ToS-compliant; requires shared server                                                                                                                  |
| Frontend ↔ API | Same-origin via Pages Function                                                          | Direct cross-origin with CORS         | First-party cookies (Safari ITP), no CORS, one URL for webhooks                                                                                        |
| Auth           | Email/password + DB sessions                                                            | OAuth / SSO                           | No external dependency; add Google SSO later                                                                                                           |
| Migrations     | Idempotent schema on boot                                                               | Migration tool                        | Fine until the first `ALTER`; adopt numbered migrations then                                                                                           |
| Hosting        | Render free; with `KEEP_AWAKE=true` the API calls its own public `/health` every 10 min | Render paid always-on                 | Demo must be free; free instances sleep after 15 min idle, which would pause chasing, so the server can keep itself awake. Move to paid for production |

### What to revisit as it grows

- Multiple API instances → run the engine as its own worker service (module already isolated).
- Email volume / deliverability → dedicated sending domain, paid provider with inbound webhooks.
- SMS → add an `sms` channel adapter (e.g. Twilio); plan step `channel` enum gains `sms`.
- Google SSO, audit export, per-campaign quiet hours and send windows.
- IMAP polling → IMAP IDLE for second-level reply latency.

## 9. Risks

| Risk                                         | Impact                                               | Mitigation                                                                                      |
| -------------------------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Streamers not in the agency's Discord server | Discord steps skipped                                | Plan falls through to email; onboarding asks streamers to join; status shown per streamer       |
| Mailjet 200/day limit                        | Large campaigns take several days to send first wave | Engine queues; show "sending paused until tomorrow" state; upgrade plan                         |
| Emails land in spam                          | Low reply rate                                       | Verified domain, SPF/DKIM/DMARC, plain-text, low volume ramp                                    |
| AI misclassifies a reply                     | Wrong branch / wrongly stopped                       | Conservative prompt; questions & low confidence go to a human; every action reversible (Resume) |
| Render free tier sleeping / monthly hour cap | Chasing pauses                                       | `KEEP_AWAKE=true`; check Render and Neon free hours; paid instance for production               |
| Webhook token leaked                         | Someone marks streamers done                         | Token per campaign; rotate in settings (planned)                                                |
