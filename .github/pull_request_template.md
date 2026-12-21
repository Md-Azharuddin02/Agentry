## What & why

<!-- One or two sentences: what changes and the reason. Link the issue if there is one. -->

## How it was tested

<!-- Tests added/updated, manual checks, screenshots for UI changes. -->

## Checklist

- [ ] `pnpm check` passes locally (lint, typecheck, test, build)
- [ ] New env vars added to `.env.example` files and `render.yaml`
- [ ] Database changes are a new `Backend/src/db/migrations/NNN_*.sql` file and are backward compatible with the running version
- [ ] API changes reflected in `Shared/src/index.ts` and `docs/API.md`
