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
    team              TEXT NOT NULL DEFAULT 'all',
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
  `CREATE TABLE IF NOT EXISTS source_data (
    source_id   TEXT PRIMARY KEY,
    rows_json   TEXT NOT NULL,
    warnings    TEXT NOT NULL DEFAULT '[]',
    row_count   INTEGER NOT NULL DEFAULT 0,
    synced_at   TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sync_log (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    source_id   TEXT NOT NULL,
    started_at  TEXT NOT NULL,
    finished_at TEXT NOT NULL,
    ok          INTEGER NOT NULL,
    trigger     TEXT NOT NULL,
    row_count   INTEGER NOT NULL DEFAULT 0,
    message     TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_sync_log_time ON sync_log (finished_at)`,
  `CREATE TABLE IF NOT EXISTS settings (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS users (
    id            TEXT PRIMARY KEY,
    email         TEXT NOT NULL UNIQUE,
    name          TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('owner', 'admin')),
    password_hash TEXT,
    status        TEXT NOT NULL CHECK (status IN ('active', 'invited', 'disabled')),
    primary_owner INTEGER NOT NULL DEFAULT 0,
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
  `CREATE TABLE IF NOT EXISTS icx_jobs (
    id          TEXT PRIMARY KEY,
    kind        TEXT NOT NULL,
    trigger     TEXT NOT NULL,
    dry_run     INTEGER NOT NULL DEFAULT 0,
    status      TEXT NOT NULL,
    label       TEXT NOT NULL,
    state_json  TEXT NOT NULL,
    message     TEXT,
    created_by  TEXT,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL,
    finished_at TEXT,
    lease_until TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_icx_jobs_status ON icx_jobs (status, created_at)`,
]

/** Columns added after a table was first created (CREATE IF NOT EXISTS never changes an existing table). */
const ADDED_COLUMNS: { table: string; column: string; ddl: string }[] = [
  { table: 'data_sources', column: 'team', ddl: "ALTER TABLE data_sources ADD COLUMN team TEXT NOT NULL DEFAULT 'all'" },
  { table: 'data_sources', column: 'last_sync_attempt_at', ddl: 'ALTER TABLE data_sources ADD COLUMN last_sync_attempt_at TEXT' },
  { table: 'data_sources', column: 'last_sync_error', ddl: 'ALTER TABLE data_sources ADD COLUMN last_sync_error TEXT' },
  { table: 'users', column: 'primary_owner', ddl: 'ALTER TABLE users ADD COLUMN primary_owner INTEGER NOT NULL DEFAULT 0' },
  { table: 'sessions', column: 'last_active_at', ddl: 'ALTER TABLE sessions ADD COLUMN last_active_at TEXT' },
]

async function upgrade(db: D1Database): Promise<void> {
  for (const c of ADDED_COLUMNS) {
    const { results } = await db.prepare(`PRAGMA table_info(${c.table})`).all<{ name: string }>()
    if (!results.some((r) => r.name === c.column)) {
      try {
        await db.prepare(c.ddl).run()
      } catch (e) {
        if (!/duplicate column/i.test(String(e))) throw e // another isolate added it first
      }
    }
  }
  // Exactly one primary Owner: the account created first (the one made with SETUP_CODE).
  await db
    .prepare(
      `UPDATE users SET primary_owner = 1 WHERE id = (SELECT id FROM users WHERE role = 'owner' ORDER BY created_at LIMIT 1)
       AND NOT EXISTS (SELECT 1 FROM users WHERE primary_owner = 1)`,
    )
    .run()
}

let ready: Promise<void> | null = null

export function ensureSchema(db: D1Database): Promise<void> {
  if (!ready) {
    ready = db
      .batch(STATEMENTS.map((sql) => db.prepare(sql)))
      .then(() => upgrade(db))
      .catch((e) => {
        ready = null // retry on the next request
        throw e
      })
  }
  return ready
}
