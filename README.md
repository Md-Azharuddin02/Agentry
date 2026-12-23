# Agentry

Outreach "chaser" for a streamer talent agency: set a goal for a group of streamers, define or describe how to chase them over Discord and email, and Agentry keeps going with each one until it's done.

> **Status: running on staging with real accounts.** Email through Mailjet, Discord messages and Gemini drafts have been tested live, and the reply mailbox signs in; a real reply has not been received yet. [Staging](https://staging.agentry-459.pages.dev/) uses the staging API on Render; pull request previews run on sample data. See [docs/EXECUTION-PLAN.md](docs/EXECUTION-PLAN.md).

Docs: [Guide for the team](docs/CLIENT-GUIDE.md) · [Architecture](docs/ARCHITECTURE.md) · [API contract](docs/API.md) · [Technology choices](docs/TECH-STACK.md) · [Execution plan](docs/EXECUTION-PLAN.md)

## Stack (all free tiers)

TypeScript everywhere · Node.js 24 + Express 5 · PostgreSQL (Neon) · React 19 + Vite · pnpm workspace · Render (API) · Cloudflare Pages (frontend) · Cloudflare Worker cron (keep-alive) · discord.js · Mailjet SMTP + Gmail IMAP · Google Gemini (optional).

## Folder structure

```
.
├── Backend/                    Express API + chasing engine (Node 24, TypeScript)
│   ├── src/
│   │   ├── index.ts            boot: migrate → first admin → channels → listen → engine; graceful shutdown
│   │   ├── app.ts              Express app: middleware, routers, error handling
│   │   ├── config/env.ts       env vars validated with zod (fails fast at boot)
│   │   ├── db/                 pg pool, migration runner, migrations/NNN_*.sql
│   │   ├── http/               AppError + error middleware, requireUser
│   │   ├── modules/            one router per API area (auth, users, campaigns, workflows,
│   │   │                       streamers, enrollments, executions, inbox, onboarding, webhooks, system)
│   │   ├── engine/             runs every streamer's plan, handles replies, emails the team
│   │   ├── channels/           email (Mailjet SMTP), reply mailbox (IMAP), Discord bot
│   │   ├── calendly/           Calendly API and webhook signature
│   │   └── ai/                 Gemini drafting and reply reading, keyword rules
│   ├── test/                   node:test against a real Postgres test DB
│   ├── Dockerfile
│   └── .env.example
├── Frontend/                   React 19 SPA (Vite, TypeScript)
│   ├── src/
│   │   ├── main.tsx, App.tsx   router + layout
│   │   ├── pages/              screens
│   │   ├── components/         layout/ (sidebar, headers) and ui/ (shared components)
│   │   ├── dev/                component review page at /dev/components (pnpm dev only)
│   │   ├── lib/                api client, data hooks, session, labels, import parser
│   │   ├── tokens.css          design tokens (colours, type, sizes)
│   │   └── styles.css          base styles + app shell
│   ├── mock/                   sample API for `pnpm dev` and staging, never production
│   ├── functions/              Cloudflare Pages Function: proxies /api and /hooks to the API
│   ├── public/_headers         security + cache headers on Cloudflare
│   ├── wrangler.toml           Cloudflare Pages project
│   ├── Dockerfile, nginx.conf.template   self-hosted alternative (used by docker compose)
│   └── .env.example, .dev.vars.example
├── Shared/                     API contract types, and the workflow rules both sides run
├── Infra/keepalive/            Cloudflare Worker cron: pings /health every 10 min so Render free doesn't sleep
├── docs/                       architecture, API contract, tech choices, execution plan, CI/CD
├── scripts/                    wait-for-version.sh (deploy verification)
├── docker-compose.yml          db + api + web locally
├── render.yaml                 Render blueprint: staging + production API services
├── biome.json                  lint + format rules
└── .github/
    ├── workflows/              checks (reusable), pull-request (staging auto-merge), deploy
    ├── actions/setup/          shared pnpm/Node/install step
    ├── dependabot.yml, pull_request_template.md
```

## Run locally

Requires Node 24, pnpm 10 and Postgres (or Docker).

**With Docker** (everything):

```bash
docker compose up --build
```
App on http://localhost:8080, API on http://localhost:4000.

**Without Docker** (hot reload):

```bash
pnpm install
```
```bash
createdb agentry && createdb agentry_test
```
```bash
cp Backend/.env.example Backend/.env && cp Backend/.env.test.example Backend/.env.test && cp Frontend/.env.example Frontend/.env
```
```bash
pnpm dev
```
App on http://localhost:5173. `/api` is answered with built-in sample data that resets when the dev server restarts, and nothing is sent; sign in as `priya@northwind.example` with any password. To use the real API on :4000 instead, set `MOCK_API=off` in `Frontend/.env`, choose your own `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `Backend/.env`, and restart. Nobody is messaged unless they are in `TEST_RECIPIENTS`.

**Checks:**

```bash
pnpm typecheck && pnpm test && pnpm build
```

## Environment

| File                 | Used by              | Notes                                                                                                              |
| -------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `Backend/.env`       | API                  | See `Backend/.env.example`. Empty value = feature off. Invalid values stop the API at boot with a list of problems |
| `Backend/.env.test`  | `pnpm test`          | Points at a throwaway test database                                                                                |
| `Frontend/.env`      | Vite dev server      | `API_ORIGIN` for the dev proxy only, never bundled                                                                 |
| `Frontend/.dev.vars` | `wrangler pages dev` | `API_ORIGIN` for the Pages Function locally                                                                        |

All real `.env*` files are git-ignored; only `*.example` files are committed.

## Quality checks

```bash
pnpm check
```

Runs lint and format (Biome), typecheck, tests and build: the same gate CI runs. `pnpm lint:fix` applies safe fixes and formatting.

## Branches and releases

`feature/*` → PR into **`staging`**: merged automatically when all checks pass, then deployed to staging. `staging` → PR into **`main`**: merged by a person, then deployed to production. Full pipeline, one-time GitHub setup and troubleshooting: [docs/CI-CD.md](docs/CI-CD.md).

## Deploy (free tiers)

After the first manual setup below, deploys run from GitHub Actions ([docs/CI-CD.md](docs/CI-CD.md)).

1. **Database: Neon.** Create a project and copy the connection string.
2. **API: Render.** New → Blueprint → this repo (`render.yaml`: `agentry-api` and `agentry-api-staging`, Docker, free plan). Set `DATABASE_URL` (a separate Neon branch per environment) and the other secrets. Migrations run on boot.
3. **Frontend: Cloudflare Pages.**

   ```bash
   pnpm --filter @agentry/frontend deploy
   ```

   `API_ORIGIN` in `Frontend/wrangler.toml` holds the Render URL for each environment.
4. **Keep the server awake.** On Render's free plan the server sleeps after 15 minutes without visitors, and outreach stops with it. Set `KEEP_AWAKE=true` on the API. Running all month takes about 180 of Neon's compute hours (the free plan has 100) and nearly all of Render's 750 free hours, so use paid plans for real campaigns. The Cloudflare Worker does the same from outside; use one or the other. For the Worker, set `HEALTH_URL` in `Infra/keepalive/wrangler.toml` to the Render URL + `/health`, then:

   ```bash
   pnpm --filter @agentry/keepalive deploy
   ```
5. **Calendly (optional):** set `CALENDLY_TOKEN` on the API. It subscribes to bookings by itself.
6. **Cal.com:** point a webhook at `https://<pages-domain>/hooks/goal/<campaign token>`.
