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
  `CREATE TABLE IF NOT EXISTS users (
    id            TEXT PRIMARY KEY,
    email         TEXT NOT NULL UNIQUE,
    name          TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('owner', 'admin')),
    password_hash TEXT,
    status        TEXT NOT NULL CHECK (status IN ('active', 'invited', 'disabled')),
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL,
    last_login_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id)`,
  `CREATE TABLE IF NOT EXISTS invites (
    token_hash TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_at    TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS login_attempts (
    email        TEXT PRIMARY KEY,
    failures     INTEGER NOT NULL,
    window_start TEXT NOT NULL
  )`,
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
