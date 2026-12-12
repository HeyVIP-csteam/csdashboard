# Development checklist

## Phase 1 — Inspection & architecture ✅
- [x] Inspect repository and environment
- [x] Architecture, infrastructure and cost proposal
- [x] Read the three INR sheets; data dictionary; data quality findings

## Phase 2 — Premium UI (in progress)
- [x] Project scaffold: Vite + React + TypeScript + Tailwind + Recharts + Lucide, Hono Worker
- [x] Layout: navy sidebar, light workspace, responsive drawer on mobile
- [x] Global date presets/custom range with previous-period comparison; brand filter
- [x] Freshness badge (demo / live / cached / stale) in the toolbar row
- [x] Centralised KPI formulas (`shared/kpi.ts`) with volume weighting and null handling
- [x] Overview, Daily Report, Peaks & Valleys, Automation, SLA Performance, QA Mistakes
- [x] Data Sources, Management Reports, User Management, Settings (informational until their phases)
- [x] One data type per page: Daily Report = daily volume + daily breakdown table; agent metrics only on SLA Performance; Overview split into Volume / Agent performance / Quality sections; cross-source metrics removed
- [x] Monthly/weekly lines use average per day (or rates) so partial periods do not look like drops; in-progress months marked *
- [x] Professional date range picker on every page (presets, two-month calendar, From/To, day count, Clear/Apply); single-day mode on Daily Report
- [x] Top bar: date, live clock with timezone choice, Auto reading toggle, light/dark theme, user menu with role preview
- [x] Cleaner pages: title only in the top bar, no explanatory paragraphs (details in ⓘ hints), page controls in one toolbar row, heatmap and Auto reading toggle removed, Overview KPI cards open their detail page
- [x] Automation rebuilt around containment rate (target 50%, Good/Low by month, monthly breakdown)
- [x] Agent Performance → SLA Performance: SLA targets, compliance, FRT/MRT by agent, agent → month → week drill-down with status
- [x] Demo data removed: analytics pages show No data yet until sheets are synced; Data Sources shows Sign-in required in production
- [x] Chat Categories module removed (category tab not maintained after May)
- [x] Branding: HeyVIP logo in the sidebar, app named Dashboard, shield favicon
- [x] All time-series charts are line charts (rankings stay as bar lists)
- [x] Roles changed to Owner (full control) and Admin (all except users and system settings)
- [ ] Review with the team, adjust design

## Phase 3 — Google Sheets integration (in progress)
- [x] Service account auth in the Worker (WebCrypto RS256 JWT, token cache)
- [x] D1 schema and migrations (`data_sources`)
- [x] Data Source management API: add / edit / enable-disable / remove / test connection
- [x] Data Sources page: paste link or ID, report type, year, Save & connect, status, inline remove confirm
- [x] Connection test reads only title + tab names and checks required tabs per report type
- [x] Parsers for the three existing layouts (`shared/parsers.ts`: month tabs, week blocks, columns found by header text)
- [x] Values are read as entered in the sheets (kept by the team: mistake dates use the sheet's year, all-zero days and 0-chat weeks count as no data); data notes flag CSAT above 100%, year mismatch, unknown mistake types
- [x] Internal / Outsource team per sheet; team switch on Overview, SLA and QA
- [x] Verified against the 2026 sheets: Nov CX agent chats 43,449 = sheet total = Skill report total

## Phase 4 — Automatic sync
- [x] Refresh button (top bar): syncs every enabled sheet, one request each
- [x] Automatic: opening the dashboard refreshes the most out-of-date sheet in the background (> 60 min old, retry after 10 min)
- [x] A failed sync keeps the last good data; freshness shows "Out of date" with the reason
- [x] Sync log (`GET /api/sync/log`)

## Phase 5 — Analytics engine
- [x] `/api/data` backed by D1; every page reads real data
- [x] Verify numbers against the sheets (checked by the team, 11 Dec 2026)

## Phase 6 — HTML report generator
- [x] Daily / Weekly / Monthly / Custom reports; team choice; sections (volume, automation, SLA, QA, peaks)
- [x] Live preview, standalone offline HTML download (logo embedded), Print / Save as PDF (A4)
- [x] Interactive report: contents sidebar with scroll highlight, clickable KPI cards, sortable tables, search, agent detail panel (weekly SLA + QA findings), chart hover values, team switch inside the report, Reset / Print
- [x] Explanations in the report: section intros, automatic key findings, definitions section; all figures computed with shared/kpi.ts
- [x] Daily Report → Export opens the day's report
- [x] Settings: SLA targets, containment target, automatic refresh interval, default date range (Owner only; stored in D1)
- [x] Sync history on Data Sources (last 50 syncs)

## Phase 7 — Authentication & access control
- [x] First Owner via one-time `SETUP_CODE`; email + password sign-in; hashed session tokens in D1
- [x] Owner / Admin roles (`shared/permissions.ts`) enforced in the API; CSRF check; sign-in lockout
- [x] User Management: add user → one-time setup link (7 days), change role, disable/enable, reset link, remove; last-Owner guard
- [x] Permission tests (local Pages dev: setup, login, invite, admin 403 on /api/users, lockout, logout)

## Phase 8 — Testing & deployment
- [x] Cloudflare Pages project config (wrangler.jsonc, Pages Function for /api, D1 binding, auto schema)
- [x] GitHub → Cloudflare Pages continuous deployment verified
- [x] Production deploy (after sign-in and roles were in place)

## Phase 9 — ICX Automation
- [x] Read ICX (auto login, token refresh) and write the Daily chat report and Skill reports into the sheets, same logic as the Apps Scripts
- [x] Owner-only page: login (encrypted), schedule (default 04:00), manual runs, test runs with "now → new", settings with import from Apps Script, history
- [x] Hourly cron Worker; runs split into small steps; retry failed days/weeks
- [ ] Set up secrets and cron Worker, test against real ICX, then turn off the Apps Script triggers

## Open items from the team
- [x] Outsource agent data (Skill and Mistake report sheets added)
- [x] GitHub write access for Claude on `HeyVIP-csteam/csdashboard`
