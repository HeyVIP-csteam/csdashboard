# Deployment — GitHub → Cloudflare Workers

The app is one Cloudflare Worker (`cs-intelligence-dashboard`) that serves the built React app and
the `/api` routes, with a D1 database. Every push to `main` builds and deploys automatically.

## 1. Create the D1 database (once)

Cloudflare dashboard → **Storage & Databases → D1** → **Create database** → name `cs-dashboard`.
Copy the **Database ID** and put it in `wrangler.jsonc` → `d1_databases[0].database_id`
(the ID is not a secret).

## 2. Connect the repository (once)

Cloudflare dashboard → **Workers & Pages → Create → Import a repository** → GitHub →
`HeyVIP-csteam/csdashboard`, branch `main`.

| Setting | Value |
|---|---|
| Project / Worker name | `cs-intelligence-dashboard` (must match `name` in `wrangler.jsonc`) |
| Build command | `npm run build` |
| Deploy command | `npm run deploy:ci` (applies D1 migrations, then `wrangler deploy`) |
| Root directory | `/` |

## 3. Secrets (when needed)

Worker → **Settings → Variables and Secrets**, type **Secret**:

| Name | When |
|---|---|
| `GOOGLE_SA_KEY` | Phase 3 — Google service account JSON key |
| `SESSION_SECRET` | Phase 7 — sign-in sessions |

Never set `APP_ENV=development` in Cloudflare. Production defaults to `APP_ENV=production`, where
every protected API route refuses requests until sign-in (Phase 7) exists.

## Current state of a deploy

Until Phase 5 the dashboards show **demo data**. Until Phase 7 there is no sign-in: anyone with the
URL can open the demo pages, and all admin actions (data sources) are refused by the API.
