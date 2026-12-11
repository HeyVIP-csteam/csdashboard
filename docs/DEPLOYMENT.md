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
| `SETUP_CODE` | One-time code to create the first Owner account (can be deleted afterwards) |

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

## Create the first Owner

1. Pages project → Settings → Variables and Secrets → add `SETUP_CODE` (type **Secret**, Production) with a long random value.
2. Redeploy (Deployments → latest → Retry deployment) so the secret is picked up.
3. Open the site. With no users yet it shows **Create the Owner account**: enter the setup code, your name, email and a password.
4. The setup page closes for good once an account exists. `SETUP_CODE` can then be deleted.
5. Add other people in **User Management → Add user**; each gets a one-time setup link (valid 7 days) to share privately.

Sessions are random tokens stored hashed in D1 (7 days, HttpOnly cookie). Passwords use PBKDF2-SHA256. Sign-in locks for 15 minutes after 8 failed attempts.
