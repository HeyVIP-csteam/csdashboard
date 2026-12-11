# Environment variables and secrets

Nothing secret is ever committed. Secrets are set in Cloudflare with
`npx wrangler secret put <NAME>` and locally in `.dev.vars` (git-ignored; see `.dev.vars.example`).

| Name | Kind | Phase | Purpose |
|---|---|---|---|
| `REPORTING_TZ` | var (wrangler.jsonc) | 2 | `Asia/Taipei` — fixed GMT+8 |
| `APP_ENV` | var | 2 | `production` in wrangler.jsonc; `development` only in local `.dev.vars` |
| `GOOGLE_SA_KEY` | **secret** | 3 | Google service account JSON key (single line). Read-only access to the sheets |
| `SESSION_SECRET` | **secret** | 7 | 32+ random bytes for signing session cookies |
| `DB` | D1 binding | 3 | Configuration, normalised data, sync logs, users, report snapshots |

## First-time Cloudflare setup

```bash
npx wrangler d1 create cs-dashboard          # paste the returned id into wrangler.jsonc
npx wrangler d1 migrations apply cs-dashboard --remote
npx wrangler secret put GOOGLE_SA_KEY        # paste the service account JSON (one line)
```

Local development uses a local D1 database: `npx wrangler d1 migrations apply cs-dashboard --local`.
For a local service account, put `GOOGLE_SA_KEY='{…json…}'` (single quotes) in `.dev.vars`.

Bindings and secrets will be added to this table as each phase introduces them.
