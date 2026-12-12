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

## Sync

- **Refresh** (top bar) re-reads every enabled sheet now.
- **Automatic**: Pages has no Cron Triggers, so freshness is kept on demand. Whenever someone opens
  the dashboard, the sheet that is most out of date (older than 60 minutes) is refreshed in the
  background. With nobody using the dashboard nothing is read, which costs nothing.
- Each sheet is synced in its own request, which keeps every request well inside the Workers Free
  plan CPU limit (parsing one 12-month sheet takes under 5 ms).
- A failed sync never deletes data: the pages keep the last good sync and show "Out of date".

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
   This first account is the **primary Owner**: nobody (other Owners included) can change its role, disable it or remove it. Forgotten password: any Owner can create a password reset link for any user, the primary Owner included (User Management → key button).
5. Add other people in **User Management → Add user**; each gets a one-time setup link (valid 7 days) to share privately. Edit (pencil) changes name, email and role. A role change asks for confirmation; nobody can change their own role or the primary Owner's role. a name change applies at once; an email change asks for confirmation, signs the person out, clears the password and shows a reset link they use to set a new one.

Sessions are random tokens stored hashed in D1 (7 days, HttpOnly cookie). Passwords use PBKDF2-SHA256. Sign-in locks for 15 minutes after 8 failed attempts.
