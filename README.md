# HeyVIP CS TEAM REPORT

Customer service analytics for the INR team: conversation volume, automation, peaks and
valleys, agent performance, QA mistakes and chat categories — read from the team's Google
Sheets, with standalone HTML management reports.

> **Status: Phase 2 (UI).** The app runs on clearly labelled demo data. Real data arrives in
> Phase 3. Do not deploy publicly before Phase 7 (authentication) is complete.
> Progress: [docs/CHECKLIST.md](docs/CHECKLIST.md)

## Stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, Recharts, Lucide
- **Hosting:** Cloudflare Pages — static app plus a Pages Function running the Hono API (`/api/*`)
- **Data (from Phase 3):** Google Sheets API via a service account → Cloudflare D1, Cron Triggers

## Project structure

```
shared/      Domain types, date helpers and all KPI formulas (used by UI and Worker)
src/         React app
  modules/   One file per page
  components/layout · ui · charts
  state/     Data, filters, session
  data/      Demo dataset (development only)
worker/      API (Hono), served by functions/api/[[path]].ts on Cloudflare Pages
functions/   Cloudflare Pages Functions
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
