# Environment variables and secrets

Nothing secret is ever committed. Secrets are set in Cloudflare with
`npx wrangler secret put <NAME>` and locally in `.dev.vars` (git-ignored; see `.dev.vars.example`).

| Name | Kind | Phase | Purpose |
|---|---|---|---|
| `REPORTING_TZ` | var (wrangler.jsonc) | 2 | `Asia/Taipei` — fixed GMT+8 |
| `APP_ENV` | var | 2 | `production` in wrangler.jsonc; `development` only in local `.dev.vars` |
| `GOOGLE_SA_KEY` | **secret** | 3 | Google service account JSON key (single line). Read-only access to the sheets |
| `SETUP_CODE` | **secret** | 7 | One-time code entered on the first-run page to create the Owner account. Only works while no users exist. |
| `ICX_KEY` | **secret** | 9 | Encrypts the ICX login saved in ICX Automation (AES-GCM). 32+ random characters. Changing it means the login must be entered again. |
| `CRON_SECRET` | **secret** | 9 | Shared with the `heyvip-icx-cron` Worker, which calls `/api/icx/cron` every hour. 32+ random characters. |
| `DB` | D1 binding | 3 | Configuration, normalised data, sync logs, users, report snapshots |

Deployment and first-time setup: see [DEPLOYMENT.md](DEPLOYMENT.md).

Bindings and secrets will be added to this table as each phase introduces them.
