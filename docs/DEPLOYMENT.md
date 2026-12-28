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
| `ICX_KEY` | ICX Automation — random string (32+ characters) that encrypts the saved ICX login |
| `CRON_SECRET` | ICX Automation — random string (32+ characters) shared with the cron Worker |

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

## ICX Automation

The dashboard reads report numbers from ICX and writes them into the existing Google Sheets — the
same work the Apps Scripts `BotAgentReport.gs` and `WeeklyReport.gs` did. The sheets stay the record;
the dashboard re-reads them after every run. Only Owners can open the page, run it or change it.

| Report | Read from ICX | Written to |
|---|---|---|
| Daily chat report | `conversations/overview` per brand bot, per day | month tab → "Day -N" row → each brand's Agent and Bot column |
| Skill report | `agents/performance/leaderboard` per week (1-7 / 8-14 / 15-21 / 22-end), every listed ICX team read on its own | each Skill report (Internal, Outsource) fills the agents of its own list, matched by name whichever team they are in → month tab → Week block (D / J / P / V), rows 3–40 |

Same rules as the scripts: whole week first, day by day when ICX times out (3 tries per day); time
columns written as text "Xm Ys"; CSAT as set in the page (default as the sheets: 3.7 → 3.70%);
finished weeks keep refreshing for 2 days; a manual month run skips filled finished weeks unless
"Re-run filled weeks" is ticked. Only the listed cells are written.

Automatic run (once a day at the hour an Owner sets, default 04:00 Taipei time):
- Daily chat report: the day before — the 1st's numbers on the 2nd, the 2nd's on the 3rd, …
- Skill report: once per finished week — Week 1 (1-7) on the 8th, Week 2 (8-14) on the 15th,
  Week 3 (15-21) on the 22nd, Week 4 (22-end) on the 1st of the next month.
- A missed run (e.g. the cron Worker was down) catches up next time (up to 31 days and 8 weeks).

### New year (e.g. 2027)

Rows are written to the sheet whose **year in Data Sources** matches the date: 31 Dec 2026 and
December Week 4 still go to the 2026 sheets; 1 Jan 2027 onwards to the 2027 sheets. Before the new
year, create the 2027 sheets (same layout), share them as Editor and add them in Data Sources with
year 2027; keep the 2026 ones enabled.

- From 15 December an amber notice at the top of the dashboard lists next year's sheets that are
  not connected yet.
- If a sheet the run needs is missing (e.g. 2 Jan 2027 with no 2027 Daily chat report), nothing is
  written. A red notice names the missing sheet and the days/weeks waiting for it. Once the sheet is
  added, the next automatic run fills in the waiting days and weeks by itself.
- The notice is shown to Owners and Admins (both can add sheets in Data Sources).

### 2027: DAILY SKILL REPORT (one row per agent per day)

From 2027 the Skill report is one sheet, "DAILY SKILL REPORT", for both teams. Add it in Data
Sources as **Skill report**, team **All teams**, year 2027, shared as **Editor**. The dashboard
recognises the layout by itself (a block per day: Date | PSD-ID | STAFF NAME | Cs Name | Team |
Total Chat | FRT | MRT | AHT | CSAT …) and shows it as "Daily Skill report · Team from sheet".

- **Team:** the Team column of the Total Summary decides: CX → Internal, INDIA → Outsource.
- **Agents:** linked by PSD-ID ("AB 12345" and "AB-12345" are the same). A PSD-ID that belonged to
  someone else in 2026 stays a separate person in date ranges across both years.
- **Weeks** on the dashboard are 1–7, 8–14, 15–21, 22–end, computed from the daily rows (chats
  added; FRT / MRT / AHT / CSAT weighted by chats, days without a value left out).
- **Mistake reports:** the Dropdown tab (PSD-ID ↔ Employee Name) links each finding to its agent.

ICX Automation for this sheet:

- **Every day** at the set hour it writes the day before: Cs Name, Team, Total Chat, FRT (s),
  MRT (s), AHT (s), CSAT (share) — columns D–J of that day's block. Columns B / C (formulas) and
  K / L are never written. An agent keeps the row with their Cs Name; a new one takes the first
  empty row. Someone in both ICX teams (CX and India) is added together into their one row.
- **Weekly check** on the 8th, 15th, 22nd and 1st: every day of the week that just finished is read
  from ICX again and compared with the sheet; missing days are filled, changed numbers are
  corrected (the run details list every change, old → new). Only when every day was read is the
  week marked complete, and ICX's whole-week total is compared with the days added up. A day ICX
  could not answer leaves the week open; the next automatic run checks it again.
- Manual runs: one day, or a month (every finished day checked + each finished week completed).
  Test runs write nothing.
- The 2026 sheets keep the weekly write; on 1 Jan 2027 December Week 4 is still written the 2026 way.
- A one-time Apps Script (FixDailySkill2027.gs) sets the sheet's own week blocks to 1–7 / 8–14 /
  15–21 / 22–end and rebuilds the CX / India summary tabs by Team.

### One-time set-up

1. **Sheets:** share the Daily chat report and both Skill reports with the service account email as
   **Editor** (Viewer is enough for the other sheets). They must be connected in Data Sources with
   the right year.
2. **Secrets** (Pages project → Settings → Variables and Secrets → type *Secret*, Production):
   `ICX_KEY` and `CRON_SECRET`, each a different random value. One way to make one: open any web
   page, press F12 → Console, type `crypto.randomUUID() + crypto.randomUUID()` and copy the result.
   Then **Deployments → latest → Retry deployment** so the new secrets are picked up.
3. **Cron Worker** (Pages has no schedule of its own):
   Workers & Pages → Create → Worker → name it `heyvip-icx-cron` → Deploy → Edit code → replace
   everything with [`cron-worker/index.js`](../cron-worker/index.js) → Deploy. Then in the Worker's
   Settings: Variables → add `PAGES_URL` = `https://heyvip-csdashboard.pages.dev` and secret
   `CRON_SECRET` = the same value as in the Pages project; Triggers → Cron → `0 * * * *` (every hour).
   Free plan; the page shows "Cron Worker connected" after its first check.
4. **ICX Automation page:** *Import from Apps Script* three times — choose the script type
   (Daily chat report / Skill report Internal / Skill report Outsource), paste that script (only its
   SETTINGS are read) — then check the brands, teams and aliases and Save. Add the ICX login (it is tested before it
   is saved; the password is encrypted and never shown again).
5. Run **Test (no write)** for a day and a month and compare with the sheets. Then turn the
   **Automatic run** on (default 04:00 Taipei time; any hour can be chosen).
6. In each Google Sheet, turn the Apps Script's auto check / daily auto-update **off** and use
   *Remove ICX login* there, so the password no longer sits in Script Properties.

### How runs work

- A run is split into small steps (one day, or one part of a week) so no request comes near the
  Workers limits. The page runs the steps while it is open; the hourly cron Worker starts the
  automatic run when it is due and finishes any run left unfinished.
- One run at a time. Failed days or weeks can be retried from the run panel (a day retries only the
  brands that failed).
- Run history (last 30) is on the page; a test run shows "now → new" for every cell it would write.

## Sign-out after inactivity

A session ends 7 days after sign-in, or earlier when the person has not used the dashboard (mouse,
keyboard, touch, scroll) for the time set in **Settings → Security → Sign out after inactivity**
(15 minutes to 8 hours; default 1 hour). A "Still there?" warning appears 1 minute before. The browser
reports the idle seconds with every API call (`x-hv-idle`), so background refreshes don't keep an idle
session alive, and the server ends the session itself when the time has passed (e.g. a laptop left
asleep). Activity in one tab keeps the other tabs signed in.
