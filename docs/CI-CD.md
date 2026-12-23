# Agentry — CI/CD

Two long-lived branches, two environments, and no direct pushes to either.

| Branch    | Environment    | How code gets in                                                            | Deploys                    |
| --------- | -------------- | --------------------------------------------------------------------------- | -------------------------- |
| `staging` | **staging**    | PR from a feature branch → **merged automatically** once every check passes | automatically, after merge |
| `main`    | **production** | PR from `staging` (or `hotfix/*`) → **merged by a person**                  | automatically, after merge |

```
feature/x ──PR──▶ staging ──(checks ✔ → auto squash-merge)──▶ Deploy → staging env
                     │
                     └──PR──▶ main ──(checks ✔ + review → manual merge)──▶ Deploy → production env
hotfix/y ─────────────PR──▶ main ──(same)──▶ production, then PR main → staging to back-merge
```

## Staging preview on Vercel

https://agentry-alpha.vercel.app/ is built by Vercel's own GitHub integration (project `agentry`, root directory `Frontend`, config in `Frontend/vercel.json`), separately from the workflows below. Pull requests get a preview the same way.

- Pull request previews run on **sample data inside the visitor's browser**: no API calls, nothing sent or saved, reset on refresh. The rule is `Frontend/mock/inBuild.ts`; a banner marks these builds.
- The staging site uses the real staging API, https://agentry-api-4wgb.onrender.com, through the `/api` and `/hooks` rewrites in `Frontend/vercel.json`. They apply to that one address only, so previews and production can't reach staging data.
- Deploy the API on Render before merging frontend changes that need it.
- The Render and Cloudflare deploy in `deploy.yml` stays failed until its environment variables are set (One-time setup below). That doesn't affect the Vercel site.

## Workflows

| File                                 | Trigger                                                   | What it does                                                                                                                                                                                                                                            |
| ------------------------------------ | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.github/workflows/checks.yml`       | called by the two below                                   | Parallel jobs: **Lint & format** (Biome) · **Typecheck** · **Test** (Postgres 18 service) · **Build** · **Docker image** (Backend, Frontend)                                                                                                            |
| `.github/workflows/pull-request.yml` | PR into `staging` or `main`                               | Runs checks. Into `main`: **Promotion source** check rejects anything but `staging` / `hotfix/*`. Into `staging`: on success, squash-merges the exact commit that was tested (`--match-head-commit`), deletes the branch, and starts the staging deploy |
| `.github/workflows/deploy.yml`       | push to `staging`/`main`, or dispatched by the auto-merge | Re-runs checks on the merged commit, deploys the API (Render deploy hook) and **waits until `/health` reports that commit**, then builds and deploys the frontend (Cloudflare Pages), then smoke-tests the app and the Pages → API proxy                |
| `.github/actions/setup`              | used by all jobs                                          | pnpm + Node from the repo's pins (`packageManager`, `.nvmrc`), cached, `--frozen-lockfile`                                                                                                                                                              |
| `.github/dependabot.yml`             | weekly                                                    | Grouped npm, Actions and Docker updates as PRs into `staging` (merged by hand)                                                                                                                                                                          |

Design points:

- **What ships is what was tested.** Auto-merge only merges the head commit that passed; deploy re-runs checks on the merge result; API deploy is confirmed by commit SHA, not by "something answered".
- **API before frontend.** Migrations are additive (see PR template), so the current frontend keeps working while the API rolls forward.
- **One deploy per environment at a time**, never cancelled midway (`concurrency`).
- **Least privilege.** Workflows default to `contents: read`; only the auto-merge job gets write scopes. Third-party actions are pinned to commit SHAs (Dependabot bumps them).
- **Fail early, explain clearly.** Missing environment config is listed by name; a failed auto-merge comments on the PR with the fix.

### Why the auto-merge dispatches the deploy

A merge made with the workflow's `GITHUB_TOKEN` does not trigger other workflows (GitHub prevents loops), so the `push` to `staging` would not start `deploy.yml`. The auto-merge job therefore starts it with `gh workflow run deploy.yml --ref staging`. Human merges into `main` trigger it through `push` as normal.

## One-time setup

Replace `OWNER/REPO` below. Requires `gh` with admin rights on the repository.

### 1. Branches and merge settings

```bash
git switch -c main && git push -u origin main
```
```bash
git switch -c staging && git push -u origin staging
```
```bash
gh repo edit OWNER/REPO --default-branch staging --enable-squash-merge --enable-merge-commit --disable-rebase-merge --delete-branch-on-merge
```
Default branch `staging` makes new PRs target it. **Merge `staging → main` with "Create a merge commit"**, not squash: squashing makes the branches diverge and the next promotion conflicts.

### 2. Branch protection

Required check names are `<caller job> / <job>` as shown on a PR.

`staging`: PR required, checks required and up to date, no approvals (the pipeline merges):

```bash
gh api -X PUT repos/OWNER/REPO/branches/staging/protection --input - <<'JSON'
{
  "required_status_checks": { "strict": true, "contexts": [
    "Checks / Lint & format", "Checks / Typecheck", "Checks / Test", "Checks / Build",
    "Checks / Docker image (Backend)", "Checks / Docker image (Frontend)"
  ]},
  "required_pull_request_reviews": { "required_approving_review_count": 0 },
  "enforce_admins": true,
  "restrictions": null,
  "allow_force_pushes": false,
  "allow_deletions": false
}
JSON
```

`main`: PR required, checks + promotion guard required, one approval, admins included:

```bash
gh api -X PUT repos/OWNER/REPO/branches/main/protection --input - <<'JSON'
{
  "required_status_checks": { "strict": true, "contexts": [
    "Promotion source",
    "Checks / Lint & format", "Checks / Typecheck", "Checks / Test", "Checks / Build",
    "Checks / Docker image (Backend)", "Checks / Docker image (Frontend)"
  ]},
  "required_pull_request_reviews": { "required_approving_review_count": 1, "dismiss_stale_reviews": true },
  "enforce_admins": true,
  "restrictions": null,
  "allow_force_pushes": false,
  "allow_deletions": false
}
JSON
```
Solo maintainer? Set `required_approving_review_count` to `0` on `main`; the merge itself stays manual.

### 3. Environments

Each environment may only be deployed from its own branch:

```bash
for pair in staging:staging production:main; do
  env=${pair%%:*}; branch=${pair##*:}
  gh api -X PUT repos/OWNER/REPO/environments/$env --input - <<<'{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}'
  gh api -X POST repos/OWNER/REPO/environments/$env/deployment-branch-policies -f name=$branch -f type=branch
done
```
Optional extra gate for production: Settings → Environments → production → Required reviewers.

### 4. Hosting

| Service                                  | Staging                                                    | Production                                                 |
| ---------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------- |
| **Neon**                                 | branch `staging` of the same project                       | branch `main`                                              |
| **Render** (`render.yaml` Blueprint)     | `agentry-api-staging` (tracks `staging`)                   | `agentry-api` (tracks `main`)                              |
| **Cloudflare Pages** (one project)       | `staging` branch → `https://staging.agentry-459.pages.dev` | production branch `main` → `https://agentry-459.pages.dev` |
| `API_ORIGIN` in `Frontend/wrangler.toml` | `[env.preview.vars]` → staging Render URL                  | `[env.production.vars]` → production Render URL            |
| Discord bot / mailbox                    | separate test bot + test mailbox                           | real ones                                                  |
| Keep-alive Worker                        | none (staging may sleep)                                   | pings production `/health`                                 |

Render's free plan includes a limited number of instance hours per month, shared by all free services in the workspace. Keeping only production awake keeps the demo within it; staging wakes on first request (~1 min).

Get each Render service's **Deploy Hook** URL (Settings → Deploy Hook). Create a Cloudflare API token with **Account → Cloudflare Pages → Edit**.

### 5. Secrets and variables

```bash
gh variable set CF_PAGES_PROJECT --body agentry
```
```bash
gh secret set CLOUDFLARE_API_TOKEN
gh secret set CLOUDFLARE_ACCOUNT_ID
```
Per environment:

```bash
gh variable set API_URL --env staging --body https://agentry-api-staging.onrender.com
gh variable set WEB_URL --env staging --body https://staging.agentry.pages.dev
gh secret set RENDER_DEPLOY_HOOK_URL --env staging
```
```bash
gh variable set API_URL --env production --body https://agentry-api.onrender.com
gh variable set WEB_URL --env production --body https://agentry.pages.dev
gh secret set RENDER_DEPLOY_HOOK_URL --env production
```

| Name                     | Kind     | Scope       | Purpose                                    |
| ------------------------ | -------- | ----------- | ------------------------------------------ |
| `CF_PAGES_PROJECT`       | variable | repo        | Cloudflare Pages project name              |
| `CLOUDFLARE_API_TOKEN`   | secret   | repo        | `wrangler pages deploy`                    |
| `CLOUDFLARE_ACCOUNT_ID`  | secret   | repo        | `wrangler pages deploy`                    |
| `API_URL`                | variable | environment | Render URL, polled for `/health` version   |
| `WEB_URL`                | variable | environment | Pages URL; smoke test and environment link |
| `RENDER_DEPLOY_HOOK_URL` | secret   | environment | Starts the Render deploy                   |

## Everyday use

1. Branch from `staging`: `feature/<short-name>`.
2. Open a PR into `staging`. Checks run; when all pass it merges itself and staging deploys (~5–10 min end to end with a cold Render build).
3. Verify on staging.
4. Release: open a PR `staging → main`, get it reviewed, **merge with a merge commit**. Production deploys.

**Hotfix:** branch `hotfix/<name>` from `main`, PR into `main`, merge, then open a PR `main → staging` so staging has the fix.

**Draft PRs** run checks but are not auto-merged until marked ready.

**Re-deploy without a code change:** Actions → Deploy → Run workflow → choose `staging` or `main`.

## Troubleshooting

| Symptom                                          | Cause / fix                                                                                                                           |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| PR comment "automatic merge into staging failed" | `staging` moved on and the branch must be up to date. Update the branch from `staging` and push                                       |
| `Promotion source` fails                         | Only `staging` or `hotfix/*` may target `main`                                                                                        |
| "Missing in the 'staging' environment: …"        | Set the listed variable/secret (section 5)                                                                                            |
| "Timed out. Last /health: …"                     | Render build failed or is still building: check the service's Events/Logs on Render. `version` shows which commit is actually running |
| Smoke test: "/api is not reaching the API"       | Pages `API_ORIGIN` missing or wrong for that environment (Preview vs Production)                                                      |
| Dependabot PR doesn't merge itself               | Intended: review and merge it by hand                                                                                                 |
