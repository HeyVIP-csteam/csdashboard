/**
 * Database schema, applied automatically the first time an isolate touches D1
 * (CREATE … IF NOT EXISTS, so it is safe to run repeatedly). Cloudflare Pages
 * builds cannot run `wrangler d1 migrations apply`, so the app creates its own
 * tables. migrations/ keeps the same SQL for reference and local tooling.
 */
const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS data_sources (
    id                TEXT PRIMARY KEY,
    name              TEXT NOT NULL,
    kind              TEXT NOT NULL CHECK (kind IN ('chat_report', 'skill_report', 'mistake_report')),
    spreadsheet_id    TEXT NOT NULL,
    year              INTEGER NOT NULL,
    description       TEXT NOT NULL DEFAULT '',
    enabled           INTEGER NOT NULL DEFAULT 1,
    status            TEXT NOT NULL DEFAULT 'not_tested' CHECK (status IN ('not_tested', 'connected', 'warning', 'error')),
    spreadsheet_title TEXT,
    last_tested_at    TEXT,
    last_message      TEXT,
    last_sync_at      TEXT,
    created_at        TEXT NOT NULL,
    updated_at        TEXT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_sources_unique ON data_sources (spreadsheet_id, kind, year)`,
]

let ready: Promise<void> | null = null

export function ensureSchema(db: D1Database): Promise<void> {
  if (!ready) {
    ready = db
      .batch(STATEMENTS.map((sql) => db.prepare(sql)))
      .then(() => undefined)
      .catch((e) => {
        ready = null // retry on the next request
        throw e
      })
  }
  return ready
}
