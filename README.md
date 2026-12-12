# HeyVIP Dashboard

Customer service analytics for the INR team: conversation volume, automation, peaks and
valleys, SLA performance and QA mistakes (Internal and Outsource teams), read from the team's
Google Sheets, with interactive offline HTML management reports.

> **Status:** live on Cloudflare Pages. Sign-in with Owner / Admin roles, Google Sheets sync
> (Refresh button plus automatic refresh), all analytics pages, Management Reports, Settings,
> ICX Automation (reads ICX and writes the Daily chat and Skill reports into the sheets, by hand or daily).
> Progress: [docs/CHECKLIST.md](docs/CHECKLIST.md)

## Stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, Recharts, Lucide
- **Hosting:** Cloudflare Pages — static app plus a Pages Function running the Hono API (`/api/*`)
- **Data:** Google Sheets API via a service account → parsed per sheet → Cloudflare D1; refreshed by the Refresh button and automatically when the dashboard is opened (interval in Settings)

## Project structure

```
shared/      Domain types, date helpers and all KPI formulas (used by UI and Worker)
src/         React app
  modules/   One file per page
  components/layout · ui · charts
  state/     Data, filters, session, settings
  reports/   Interactive HTML report (data model + self-contained template)
worker/      API (Hono), served by functions/api/[[path]].ts on Cloudflare Pages
functions/   Cloudflare Pages Functions
cron-worker/ Tiny scheduled Worker that starts the daily ICX run (Pages has no cron)
docs/        Data dictionary, KPI formulas, environment, checklist
```

## Development

```bash
npm install
npm run dev          # UI at http://localhost:5173
npm run dev:worker   # built app + API on http://localhost:8787 (run npm run build first)
npm run typecheck
npm run build
```

## Documentation

- [Data dictionary](docs/DATA_DICTIONARY.md) — which sheet, tab and cells feed each metric
- [KPI formulas](docs/KPI_FORMULAS.md)
- [Environment variables & secrets](docs/ENVIRONMENT.md)
- [Deployment (GitHub → Cloudflare Pages)](docs/DEPLOYMENT.md)

## Rules

- No credentials in the repository or the browser. Secrets live in Cloudflare.
- No invented numbers: missing data is shown as N/A, never 0.
- Every metric is computed in `shared/kpi.ts`.
