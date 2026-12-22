# Agentry: Technology Choices

The client fixed **Node.js 24 + Express, React 19, a SQL database, pnpm, and a frontend on Cloudflare.** On top of that:

- **TypeScript** is used everywhere.
- This is a **demo for the client**, so every hosted service runs on a **free tier**. The one optional exception is the Claude API, which is pay-per-use.

Everything else below is chosen so that a small, non-specialist team can run it, using the fewest moving parts that meet the requirements in [ARCHITECTURE.md](ARCHITECTURE.md).

Guiding rules:

- Prefer the platform and the standard library.
- Add a dependency only when it removes real risk or real code.
- Don't add a service whose only job is to support another service.

## Summary

| Layer                 | Choice                                                                      | Cost                      | Rejected alternatives                |
| --------------------- | --------------------------------------------------------------------------- | ------------------------- | ------------------------------------ |
| Language              | TypeScript (strict) across backend, frontend, shared types and infra        | Free                      | Plain JavaScript                     |
| Runtime               | Node.js 24 (LTS)                                                            | Free                      | (required)                           |
| HTTP                  | Express 5                                                                   | Free                      | Fastify, NestJS                      |
| Database              | PostgreSQL on **Neon** (free tier)                                          | Free                      | MySQL, SQLite, MongoDB               |
| DB access             | `pg` + hand-written SQL, numbered `.sql` migrations                         | Free                      | Prisma, Drizzle, Knex                |
| Job queue / scheduler | Postgres table + `FOR UPDATE SKIP LOCKED`, in-process loop                  | Free                      | Redis + BullMQ, pg-boss              |
| Validation            | zod: request bodies, env vars, plan documents, AI output                    | Free                      | Joi, ajv                             |
| API contract          | `Shared/` package of TypeScript types used by both sides                    | Free                      | OpenAPI codegen, tRPC                |
| Auth                  | Email/password, `node:crypto` scrypt, sessions in Postgres, `cookie-parser` | Free                      | Passport, JWT, Auth0/Clerk           |
| Discord               | discord.js (official bot, gateway)                                          | Free                      | Raw REST, user-account automation    |
| Email out             | nodemailer → **Brevo** SMTP (free: 300/day)                                 | Free                      | Resend, Postmark, SES                |
| Email in              | imapflow + mailparser on a **Gmail** reply mailbox                          | Free                      | Provider inbound webhooks (paid)     |
| Booking detection     | **Cal.com** webhook (free plan)                                             | Free                      | Calendly (webhooks need a paid plan) |
| AI                    | Anthropic SDK, Claude Opus 5.5, structured outputs                          | **Pay per use, optional** | OpenAI, rules only                   |
| Frontend              | React 19 + Vite, React Router 7, plain CSS with design tokens               | Free                      | Next.js, Tailwind, component kit     |
| Frontend hosting      | **Cloudflare Pages** + a Pages Function proxy                               | Free                      | Workers static assets, Netlify       |
| API hosting           | **Render** free web service (Docker)                                        | Free                      | Fly.io, Railway (no free tier), VPS  |
| Keep-alive            | **Cloudflare Worker cron** pinging `/health` every 10 min                   | Free                      | UptimeRobot, Render paid plan        |
| Containers            | Docker multi-stage images + docker compose for local                        | Free                      | (none)                               |
| CI                    | GitHub Actions: typecheck, test with a Postgres service, build              | Free                      | (none)                               |
| Tests                 | `node:test` via `tsx`, against a real Postgres test database                | Free                      | Jest, Vitest, mocked DB              |
| Package manager       | pnpm workspace (`Backend`, `Frontend`, `Shared`, `Infra/*`)                 | Free                      | (required)                           |

## Decisions in detail

### TypeScript everywhere

The API contract (`docs/API.md`) lives as types in `Shared/src/index.ts`, and both the backend and the frontend import them. A change to a response shape becomes a compile error on both sides instead of a runtime bug. `Shared/src/workflow.ts` also holds the workflow rules both sides run; `pnpm build` compiles it for the production server, which starts with `--conditions=built`. Everything else in the package is **types only**:

- every import is erased at compile time, so it needs no build step and adds nothing to the backend image;
- runtime validation stays where untrusted data enters: zod at the HTTP boundary, on env vars and on AI output.

Settings: `strict`, `noUncheckedIndexedAccess` and `verbatimModuleSyntax` in a shared `tsconfig.base.json`.

How each part is built and run:

| Part                                 | Development                            | Production                                            |
| ------------------------------------ | -------------------------------------- | ----------------------------------------------------- |
| Backend                              | `tsx watch`                            | compiled with `tsc` to `dist/`, run with plain `node` |
| Frontend                             | Vite (type-checks with `tsc --noEmit`) | Vite build                                            |
| Pages Function and keep-alive Worker | Cloudflare's Worker types              | Cloudflare's Worker types                             |

### Express 5

Required by the client, and a good fit. Express 5 passes rejected promises from async handlers on to the error middleware, so handlers just `throw new AppError(code, message)` and one middleware produces the `{ error: { code, message, details? } }` body. The API is about 25 routes, one router per area under `Backend/src/modules/`. A framework with dependency injection and modules (NestJS) would add ceremony without value.

### PostgreSQL on Neon (free)

- **Why Postgres over other SQL databases:**
  - `FOR UPDATE SKIP LOCKED` makes a queue without Redis;
  - partial unique indexes prevent double sends;
  - `JSONB` stores plan documents;
  - `make_interval` handles scheduling in SQL.
- **Why not SQLite:** Render's free disk is wiped on every deploy, while a managed database keeps its data and has backups.
- **Why Neon:** it has a free tier, managed backups, and branches for staging. It requires SSL (`DATABASE_SSL=true`).
- **Free-tier caveat:** Neon suspends compute when it's idle, and the engine's 15-second tick keeps it awake. That counts against the free monthly compute hours. Two levers keep it inside the limit if a demo runs continuously:
  - raise the tick interval;
  - set `ENGINE=off` between demos.

### Plain SQL with `pg` and numbered migrations

There are six tables and a dozen distinctive queries (queue claiming, partial indexes, JSONB lookups). An ORM would hide exactly the SQL features the design depends on. All queries are parameterised.

Migrations are plain files, `Backend/src/db/migrations/NNN_*.sql`. A 30-line runner on boot handles them:

- each file runs once, in order, in its own transaction;
- the runner records each one in `schema_migrations`;
- a Postgres advisory lock stops two starting instances from racing.

### Postgres as the queue

Volume is about 15,000 jobs a month. A `next_run_at` column plus `SKIP LOCKED` claiming gives three things with zero extra infrastructure:

- durability;
- restart safety;
- visibility, because the queue is the same data the scoreboard shows.

**pg-boss** was the closest alternative. It was rejected because the "jobs" here are long-lived enrollments with their own state, not fire-and-forget tasks, and the UI needs to query them anyway.

### zod at every boundary

zod validates the places where untrusted data enters:

- **Env vars** (`Backend/src/config/env.ts`): the server refuses to start and lists every bad or missing value.
- **Request bodies**: `parseBody` returns a 400 `VALIDATION_ERROR`.
- **Plan documents**: the same schema checks manual saves and AI drafts.
- **AI output**: the schema is passed to Claude as the structured-output format, and the result is re-checked.

### Auth without a library

This is a small team's internal tool, so auth is built from standard parts:

- passwords hashed with `scrypt` from `node:crypto`;
- random session tokens stored in Postgres, which can be revoked (JWTs can't);
- an httpOnly, `SameSite=Lax`, `Secure` cookie.

Passport or JWTs would add attack surface without benefit, and hosted auth (Clerk, Auth0) would add a vendor. `requireUser` fails closed: until sessions are implemented, every `/api/*` route returns 401.

### discord.js (free)

An official-API bot connected to Discord's gateway gets streamers' DM replies in real time, with no polling, and the library handles reconnects and rate limits. Discord only lets a bot DM users who share a server with it, which is an explicit product constraint and is shown in the UI. Automating a personal user account is rejected: it breaks Discord's Terms of Service and risks the agency's account.

### Email: Brevo SMTP out, Gmail IMAP in (both free)

- **Brevo:** the free tier allows 300 emails a day. It uses standard SMTP through nodemailer, so the code doesn't depend on Brevo, and another provider can be swapped in with env vars alone.
- **Inbound:** Brevo's free tier can't receive email. Outgoing mail therefore sets `Reply-To` to a Gmail mailbox (logging in with an app password), which **imapflow** reads and **mailparser** parses. The team can also see replies in that normal inbox.
- **Demo limit:** 300 a day is about one campaign's first wave. The engine queues anything over the limit until the next day.
- **Upgrade path:** a paid provider with inbound webhooks and a dedicated sending domain.

### Claude (optional, pay per use)

- **Model:** `claude-opus-5-5`, with `effort: low` for classifying replies (short and frequent) and `medium` for drafting plans.
- **Output:** structured outputs (`messages.parse` + zod) guarantee JSON in the expected shape, and the server still re-validates it.
- **Cost:** a few dollars a month at demo volume. It's the only part of the stack that isn't free.
- **Without a key**, the demo still works:
  - replies are sorted by conservative keyword rules, and anything unclear goes to a human;
  - "describe it" drafting is switched off, while the manual plan builder keeps working.

### React 19 + Vite, React Router, plain CSS

- **Vite** builds a static single-page app in under a second, which suits Cloudflare Pages. Next.js server rendering isn't needed for a logged-in internal tool and would complicate deploying to Pages.
- **React Router 7** (library mode) covers about five routes.
- **Plain CSS with CSS variables** (`Frontend/src/tokens.css`) acts as a small design system of colours, radii and status tones. The "if it's ugly they'll go back to the spreadsheet" requirement is met by deliberate design rather than a big component kit.
- **Lucide icons** and **self-hosted Geist fonts** (Fontsource) were the first UI additions. Menus, dialogs and tooltips use the browser's own popover and `<dialog>`. **React Flow 13** (`@xyflow/react`) draws the workflow canvas and loads only with the editor.
- **No global state library:** each page fetches what it shows, and polling every 20–30 seconds keeps the scoreboard and inbox fresh.
- **API client:** `src/lib/api.ts` is a typed `fetch` wrapper. It throws `ApiRequestError` carrying the server's `code` and user-facing `message`.

### Cloudflare Pages + Pages Function proxy (free)

A small Pages Function (`Frontend/functions/`) forwards `/api/*` and `/hooks/*` to Render. As a result:

- the session cookie is **first-party**, so Safari's third-party-cookie blocking doesn't break login;
- no CORS configuration is needed;
- webhook URLs live on the app's own domain.

It's configured with a single variable, `API_ORIGIN`. `public/_headers` adds security and caching headers.

### Render free + Cloudflare Worker keep-alive

The API is deployed as a Docker image from the `render.yaml` blueprint, which gives git-push deploys, health checks and secret management.

**Free-plan limits and how they're handled:**

- **Sleeping:** a free instance sleeps after 15 minutes without traffic, and a sleeping instance can't send scheduled follow-ups. A free Cloudflare Worker cron (`Infra/keepalive/`) pings `/health` every 10 minutes to keep it awake.
- **Monthly hours:** Render's free plan has a monthly cap on instance hours. Check Render's current free allowance before a long demo, because an always-on instance may come close to it.
- **Slow first start:** expect a short cold start after a deploy.

**Production path:** a paid always-on instance. The keep-alive Worker can then be deleted.

### Docker

- **`Backend/Dockerfile`:** a multi-stage build (pnpm install → `tsc` → `pnpm deploy --prod`). The final image contains only `dist/` and production dependencies, runs as the non-root `node` user, and has a `HEALTHCHECK`. Render builds this same image.
- **`Frontend/Dockerfile`:** the Vite build behind nginx. nginx does the Pages Function's proxying, so the full stack runs without Cloudflare.
- **`docker-compose.yml`:** Postgres + API + web. The database port isn't published to the host, and the API reaches it inside Docker as `db:5432`.

### Testing and CI

- **Tests:** `node:test` (built into Node) run through `tsx`, against a real Postgres database. The engine's correctness lives in SQL (locking, unique indexes, scheduling), so mocking the database would test nothing important. Channels are stubbed at the `ChannelAdapter` interface.
- **CI:** GitHub Actions runs `pnpm typecheck`, `pnpm test` against a Postgres 18 service container, and `pnpm build` on every push and pull request.

## Accounts and secrets required (all free)

| Service                            | Needed for                      | Config                                                                     |
| ---------------------------------- | ------------------------------- | -------------------------------------------------------------------------- |
| GitHub                             | Source code, CI, Render deploys | repository                                                                 |
| Neon                               | Database                        | `DATABASE_URL`, `DATABASE_SSL=true`                                        |
| Render                             | API hosting                     | Blueprint + the env vars in `Backend/.env.example`                         |
| Cloudflare                         | Frontend + keep-alive Worker    | Pages project with `API_ORIGIN`; Worker `HEALTH_URL`                       |
| Discord Developer Portal           | Bot                             | `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID`; Server Members intent switched on |
| Brevo                              | Sending email                   | `SMTP_USER`, `SMTP_PASS`, verified `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME` |
| Gmail (or any IMAP mailbox)        | Receiving replies               | `EMAIL_REPLY_TO`, `IMAP_USER`, `IMAP_PASS` (app password)                  |
| Cal.com                            | Goal detection                  | Webhook → `https://<pages-domain>/hooks/goal/<token>`                      |
| Anthropic Console (optional, paid) | AI                              | `ANTHROPIC_API_KEY`                                                        |
| (none)                             | First login                     | `ADMIN_EMAIL`, `ADMIN_PASSWORD`                                            |

## Moving from demo to production

| Demo (free)                              | Production                                                                |
| ---------------------------------------- | ------------------------------------------------------------------------- |
| Render free + keep-alive cron            | Render paid always-on instance                                            |
| Neon free                                | Neon paid (more compute hours, longer history)                            |
| Brevo free, 300/day, from a free mailbox | Paid sending with a verified domain (SPF/DKIM/DMARC) and inbound webhooks |
| AI optional                              | AI on                                                                     |
