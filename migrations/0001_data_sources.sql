-- Data sources registered by Owners/Admins in the Data Sources page.
CREATE TABLE IF NOT EXISTS data_sources (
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
);

-- The same spreadsheet cannot be registered twice as the same report type for the same year.
CREATE UNIQUE INDEX IF NOT EXISTS idx_sources_unique ON data_sources (spreadsheet_id, kind, year);
