# Deployment — GitHub → Cloudflare Pages

The app is a Cloudflare Pages project (`heyvip-csdashboard`):

- `dist/` — the built React app (static files, SPA fallback built in)
- `functions/api/[[path]].ts` — Pages Function that runs the API (`worker/`) for every `/api/*` request
- D1 database `cs-dashboard`, bound as `DB` in `wrangler.jsonc`

Every push to `main` builds and deploys automatically.

## Pages project settings

Cloudflare dashboard → **Workers & Pages → heyvip-csdashboard → Settings → Build**:

| Setting | Value |
|---|---|
| Production branch | `main` |
| Framework preset | None |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Root directory | `/` |
| Node version | from `.node-version` (22) — no setting needed |

Bindings (D1) and plain variables come from `wrangler.jsonc`; the `name` there must match the Pages
project name.

## Database

Tables are created automatically on first use (`worker/schema.ts`, `CREATE … IF NOT EXISTS`), so no
manual SQL or migration step is needed. `migrations/` holds the same SQL for reference.

## Secrets (when needed)

Pages project → **Settings → Variables and Secrets** → add as **Secret** for Production:

| Name | When |
|---|---|
| `GOOGLE_SA_KEY` | Phase 3 — Google service account JSON key |
| `SESSION_SECRET` | Phase 7 — sign-in sessions |

Never set `APP_ENV=development` in Cloudflare. Production uses `APP_ENV=production`, where every
protected API route refuses requests until sign-in (Phase 7) exists.

## Scheduled sync (Phase 4)

Pages has no Cron Triggers. Scheduled sync will run from a small companion Worker in this repo that
calls the same sync code; it is free on the Workers Free plan's cron allowance.

## Local development

```bash
npm run build
echo "APP_ENV=development" > .dev.vars
npm run dev:worker          # wrangler pages dev dist — app + API + local D1 on :8787
```

## Current state of a deploy

Analytics pages show **No data yet** until the Google Sheets are connected and synced. Until Phase 7
there is no sign-in: anyone with the URL can open the pages, and all admin actions (data sources)
are refused by the API.
