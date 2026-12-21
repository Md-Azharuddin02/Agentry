# Agentry — Execution Plan

How to go from these documents to a running, deployed product. Based on [ARCHITECTURE.md](ARCHITECTURE.md), [API.md](API.md) and [TECH-STACK.md](TECH-STACK.md).

**Assumptions:** one full-stack engineer (estimates in engineer-days, "d"); client provides accounts and access promptly; v1 scope as in Architecture §2. Total ≈ **15–18 d** of build plus account setup and a pilot week.

## Phase 0 — Accounts & access (client, in parallel with Phase 1)

Nothing here blocks local development, but each item blocks its integration phase.

| #   | Item                                                                                                 | Owner                     | Blocks  |
| --- | ---------------------------------------------------------------------------------------------------- | ------------------------- | ------- |
| 0.1 | GitHub repository created                                                                            | Engineer                  | Phase 7 |
| 0.2 | Neon project → connection string                                                                     | Client                    | Phase 7 |
| 0.3 | Render account linked to GitHub (free plan)                                                          | Client                    | Phase 7 |
| 0.4 | Cloudflare account; engineer gets Pages access or runs `wrangler login`                              | Client                    | Phase 7 |
| 0.5 | Discord: agency server exists; application + bot created; Server Members intent; bot added to server | Client (guided by README) | Phase 4 |
| 0.6 | Brevo account; sender address verified (ideally a domain with SPF/DKIM)                              | Client                    | Phase 4 |
| 0.7 | Reply mailbox (e.g. Gmail) with 2-step verification + app password                                   | Client                    | Phase 4 |
| 0.8 | Anthropic Console account + API key                                                                  | Client                    | Phase 5 |
| 0.9 | Cal.com account with the intro-call event                                                            | Client                    | Phase 6 |

## Phase 1 — Foundation (2 d)

| Task                                                                  | Done when                                               |
| --------------------------------------------------------------------- | ------------------------------------------------------- |
| pnpm workspace (`backend/`, `frontend/`), Node 24 pinned, lint/format | `pnpm install && pnpm dev` runs both apps               |
| Schema (Architecture §4.1) applied on boot; DB helpers                | Fresh DB gets all tables and indexes                    |
| Express app: JSON, cookies, error middleware, `/health`               | `/health` returns DB status                             |
| Auth: scrypt, sessions, login/logout/me, admin seed, `requireUser`    | Login works; protected route returns 401 without cookie |
| Test harness: `node:test` against `agentry_test` DB                   | `pnpm test` green in CI                                 |

## Phase 2 — Campaigns, plans & import (2.5 d)

| Task                                                                      | Done when                                                           |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Plan schema + validator (forward-only refs, ≥1 message, existing targets) | Unit tests cover valid plan, loops, missing targets, empty messages |
| Campaign CRUD, launch/pause, webhook token                                | API contract §Campaigns satisfied                                   |
| Streamer import with de-dup and per-row errors                            | 300-row import < 2 s; bad rows reported, good rows kept             |
| Enrollment listing + detail endpoints                                     | Scoreboard data returns counts and per-row status                   |

## Phase 3 — Engine (3 d) — _highest-risk core, built and tested before channels_

| Task                                                                                                   | Done when                                                         |
| ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| Claim loop with `SKIP LOCKED` + lock expiry                                                            | Two engine instances never process the same enrollment (test)     |
| Step execution: message / wait / branch / stop, `advance` scheduling                                   | Test: send → wait scheduled 2 d out → branch routes correctly     |
| Idempotent sends (reserve row, unique index)                                                           | Re-running a step never sends twice (test)                        |
| Retry/backoff + permanent-failure skip                                                                 | Transient error retried 1/5/30 min; permanent skips with event    |
| Inbound handling + global intent rules (no → stop, question → human, done → complete, reply ends wait) | Tests per intent                                                  |
| Goal webhook payload matching                                                                          | Cal.com-shaped and arbitrary payloads complete the right streamer |
| Channel adapter interface with stub adapters                                                           | Whole engine testable with no network                             |

## Phase 4 — Real channels (2.5 d)

| Task                                                                         | Done when                                                |
| ---------------------------------------------------------------------------- | -------------------------------------------------------- |
| Email out: nodemailer → Brevo, Message-ID, Reply-To, threading headers       | Real email received in a test inbox, follow-ups threaded |
| Email in: IMAP poll, parse, strip quoted text, mark seen after store         | Reply in Gmail appears as classified inbound within 60 s |
| Discord: bot login, DM send, handle→id resolution via server, DM receive     | Real DM to a test account; reply appears in app          |
| Per-channel pacing; permanent-error mapping (Discord 50007, missing address) | DMs-closed user is skipped with a clear note             |
| `/api/status` + channel health on `/health`                                  | Team page shows each connection's state                  |

## Phase 5 — AI (1.5 d)

| Task                                                                | Done when                                                                         |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Reply classifier (structured output, low effort) + keyword fallback | Labelled sample of ~30 realistic replies ≥ 90% correct; unclear ones → `question` |
| Describe-it drafter (structured output → normalise → validate)      | 10 varied descriptions each produce a valid, sensible plan                        |
| Failure handling: refusal, timeout, no key                          | UI shows plain message; builder still usable                                      |

## Phase 6 — Frontend (4 d) — can start after Phase 2 against the API contract

| Task                                                                                                                                                      | Done when                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Design tokens + layout shell, login, setup banner                                                                                                         | Matches look-and-feel review with the client                                             |
| Campaigns list with progress bars; new-campaign dialog                                                                                                    | —                                                                                        |
| Plan builder: add/remove steps anywhere, channel/subject/body, variables, wait, "depending on reply" routes, "Then…" jumps, save with server errors shown | A non-technical teammate builds the "Discord → wait → email / booking link" plan unaided |
| Describe-it panel with examples; draft loads unsaved                                                                                                      | —                                                                                        |
| Import: paste from spreadsheet / CSV upload, preview, per-row results                                                                                     | —                                                                                        |
| Progress scoreboard: totals, filters, "where they are" in words                                                                                           | —                                                                                        |
| Streamer drawer: conversation, timeline, mark done / stop / resume-from-step, manual reply                                                                | —                                                                                        |
| Inbox with AI summary + intent; Team page with connections; Cal.com webhook instructions in Settings                                                      | —                                                                                        |
| Accessibility pass (keyboard, focus, labels, contrast) and mobile layout                                                                                  | —                                                                                        |
| Cloudflare Pages Function proxy for `/api` and `/hooks`                                                                                                   | Works under `wrangler pages dev`                                                         |

## Phase 7 — Deploy (1 d)

| Task                                                                      | Done when                                                   |
| ------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `render.yaml` blueprint (Docker, free plan); secrets set; health check    | API live at `https://<service>.onrender.com/health`         |
| Keep-alive Worker (`Infra/keepalive`) deployed with the Render health URL | Render instance stays awake; scheduled sends go out on time |
| Neon connected with SSL                                                   | Schema created on first boot                                |
| Cloudflare Pages project, `API_ORIGIN`, build + deploy                    | App live at `https://<project>.pages.dev`, login works      |
| Cal.com webhook pointed at production                                     | Test booking marks a test streamer done                     |
| GitHub Actions: tests on PR (Postgres service container)                  | Red/green on every PR                                       |

## Phase 8 — Hardening & pilot (2 d + 1 pilot week)

| Task                                                                     | Done when                                            |
| ------------------------------------------------------------------------ | ---------------------------------------------------- |
| End-to-end run with 5 internal "streamers" across both channels          | Every path in the sample plan observed in production |
| Security review: auth, webhook tokens, input validation, secret handling | No high findings open                                |
| Ops runbook: rotating keys, Brevo daily cap, what "Problem" status means | Written in README                                    |
| Pilot: one real campaign (~50 streamers) alongside the spreadsheet       | Team agrees numbers match; spreadsheet retired       |

## Milestones

| Milestone           | Contents                                                                 | Cumulative |
| ------------------- | ------------------------------------------------------------------------ | ---------- |
| M1 — Engine proven  | Phases 1–3: everything works end-to-end with stub channels, fully tested | ~7.5 d     |
| M2 — Real messages  | Phase 4: real Discord + email both directions                            | ~10 d      |
| M3 — Usable product | Phases 5–6: AI and complete UI, demo to client                           | ~15.5 d    |
| M4 — Live           | Phase 7: deployed, links delivered (GitHub + app URL)                    | ~16.5 d    |
| M5 — Adopted        | Phase 8: pilot campaign run, spreadsheet retired                         | +1 week    |

## Critical path & parallelism

```
P1 ──► P2 ──► P3 ──► P4 ──► P5 ──► P7 ──► P8
         └──────► P6 (UI, against the API contract) ──┘
P0 (client accounts) must land before P4 (Discord/Brevo/IMAP), P5 (AI key) and P7 (hosting).
```
The most likely schedule risk is **Phase 0** (Discord bot setup, Brevo sender verification), not code. Start it on day 1.

## Test strategy

| Level       | What                                                                                               | Tooling                                    |
| ----------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Unit        | Plan validation, routing, templating, keyword classifier, CSV parsing, quoted-email stripping      | `node:test`                                |
| Integration | Engine against real Postgres with stub channels: scheduling, idempotency, intents, webhooks, pause | `node:test` + test DB                      |
| Contract    | Each endpoint's success and error shapes per API.md                                                | `node:test` + `fetch` against a booted app |
| Channel     | Real SMTP to a local sink; real Discord DM to a test account; IMAP against a test mailbox          | Manual + scripted smoke                    |
| UI / E2E    | Create → build plan → import → launch → reply → webhook → done                                     | Browser-driven smoke test                  |
| AI quality  | Labelled reply set + draft prompts                                                                 | Small eval script run on prompt changes    |

## Definition of done (v1)

- All functional requirements F1–F10 demonstrable in production.
- Tests green in CI; no double send or dropped streamer in the integration suite.
- Client receives: GitHub repo link, live app URL (Cloudflare), README with setup for each channel.
- A teammate who has never seen the app can create and launch a campaign in under 10 minutes.

## Open questions for the client

1. Sending domain: will outreach email come from a custom domain (recommended for deliverability) or a free mailbox?
2. Is 300 emails/day (Brevo free) enough, or should we plan the paid tier from the start?
3. Should a reply the AI reads as "already done" mark the streamer done automatically (current design) or wait for team confirmation?
4. Any send-time windows (e.g. no messages overnight in the streamer's timezone)?
5. Who on the team owns the server settings (keys, Discord bot) after hand-over?
