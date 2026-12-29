/**
 * Sync: reads each enabled Google Sheet, parses its month tabs and stores the
 * result in D1 (one row per source). Pages hold no data of their own; /api/data
 * merges the stored rows.
 *
 * One source is synced per request, which keeps each request small:
 *  - the Refresh button syncs every enabled source, one request each
 *  - opening the dashboard syncs the source that is most out of date, in the
 *    background, once it is older than the interval set in Settings
 * A failed sync never removes the data from the last good sync.
 */
import { Hono } from 'hono'
import { MONTHS, dailyToWeekly, isDailySkillTab, monthOfTab, parseChatTab, parseDailySkillTab, parseDropdown, parseMistakeTab, parseSkillTab, type DailySkillRow, type Rows } from '../shared/parsers'
import { separateReusedIds } from '../shared/agents'
import type { DataSource, SourceKind, Team } from '../shared/sources'
import type { AgentDaily, AgentWeekly, DailyVolume, Dataset, Freshness, QaMistake, Team as AgentTeam } from '../shared/types'
import { requirePermission } from './auth'
import type { AppEnv, Env } from './env'
import { GoogleApiError, GoogleConfigError, batchGetValues, getSpreadsheetMeta } from './google'
import { loadSettings } from './settings'

/** Shown as out of date when the oldest source is older than this. */
const STALE_HOURS = 6
/** A sync attempt blocks another automatic attempt for this long (so a failing sheet is not hammered). */
const RETRY_MINUTES = 10

// Skill report: rows 1–120 hold the 2026 weekly layout; the 2027 daily layout has a block per day down to row ~1220.
const RANGE: Record<SourceKind, string> = { chat_report: 'A1:Z45', skill_report: 'A1:AF1230', mistake_report: 'A1:J600' }

interface SourceRow {
  id: string
  name: string
  kind: SourceKind
  team: Team | null
  spreadsheet_id: string
  year: number
  enabled: number
  last_sync_at: string | null
  last_sync_attempt_at: string | null
  last_sync_error: string | null
}

type Parsed = {
  daily?: DailyVolume[]
  agentWeekly?: AgentWeekly[]
  agentDaily?: AgentDaily[]
  mistakes?: QaMistake[]
  /** Skill report layout found in the sheet: 'weekly' (2026) or 'daily' (2027 DAILY SKILL REPORT) */
  layout?: 'weekly' | 'daily'
  /** Daily layout: agents and days read, shown in Data Sources */
  summary?: { agents: number; internal: number; outsource: number; days: number; rows: number }
}

const agentTeam = (t: Team | null): AgentTeam => (t === 'outsource' ? 'Outsource' : 'Internal')

export interface SyncResult {
  sourceId: string
  ok: boolean
  rows: number
  warnings: string[]
  message: string
}

export async function syncSource(env: Env, id: string, trigger: 'manual' | 'auto'): Promise<SyncResult> {
  const src = await env.DB.prepare('SELECT * FROM data_sources WHERE id = ?').bind(id).first<SourceRow>()
  if (!src) return { sourceId: id, ok: false, rows: 0, warnings: [], message: 'Source not found' }
  const started = new Date().toISOString()
  await env.DB.prepare('UPDATE data_sources SET last_sync_attempt_at = ? WHERE id = ?').bind(started, id).run()

  try {
    const meta = await getSpreadsheetMeta(env.GOOGLE_SA_KEY, src.spreadsheet_id)
    const tabs = meta.tabs.map((t) => ({ title: t.title, month: monthOfTab(t.title) })).filter((t): t is { title: string; month: number } => t.month !== null)
    // One tab per month; if a month appears twice, the first tab wins.
    const byMonth = new Map<number, string>()
    for (const t of tabs) if (!byMonth.has(t.month)) byMonth.set(t.month, t.title)
    const months = [...byMonth.entries()].sort((a, b) => a[0] - b[0])
    const ranges = months.map(([, title]) => `'${title.replace(/'/g, "''")}'!${RANGE[src.kind]}`)
    // Mistake reports: the "Dropdown" tab links each Employee Name to its PSD-ID.
    const dropdown = src.kind === 'mistake_report' ? meta.tabs.find((t) => t.title.trim().toLowerCase() === 'dropdown')?.title : undefined
    if (dropdown) ranges.push(`'${dropdown.replace(/'/g, "''")}'!A1:B200`)
    const values = await batchGetValues(env.GOOGLE_SA_KEY, src.spreadsheet_id, ranges)
    const idByName = dropdown ? parseDropdown((values[months.length]?.values ?? []) as Rows) : undefined
    const dailyRows: DailySkillRow[] = []

    const parsed: Parsed = {}
    const warnings: string[] = []
    const missing = MONTHS.filter((_, i) => !byMonth.has(i + 1))
    if (missing.length && missing.length < 12) warnings.push(`Month tabs not found: ${missing.join(', ')}`)
    months.forEach(([month], i) => {
      const rows = (values[i]?.values ?? []) as Rows
      if (src.kind === 'chat_report') {
        const r = parseChatTab(rows, src.year, month)
        ;(parsed.daily ??= []).push(...r.rows)
        warnings.push(...r.warnings)
      } else if (src.kind === 'skill_report') {
        if (isDailySkillTab(rows)) {
          // 2027 layout: one row per agent per day; the Team column says Internal (CX) or Outsource (INDIA).
          parsed.layout = 'daily'
          const r = parseDailySkillTab(rows, src.year, month)
          dailyRows.push(...r.rows)
          warnings.push(...r.warnings)
        } else {
          parsed.layout ??= 'weekly'
          const r = parseSkillTab(rows, src.year, month, agentTeam(src.team))
          ;(parsed.agentWeekly ??= []).push(...r.rows)
          warnings.push(...r.warnings)
        }
      } else {
        const r = parseMistakeTab(rows, src.year, month, agentTeam(src.team), src.id, idByName)
        ;(parsed.mistakes ??= []).push(...r.rows)
        warnings.push(...r.warnings)
      }
    })
    if (dailyRows.length || parsed.layout === 'daily') {
      ;(parsed.agentWeekly ??= []).push(...dailyToWeekly(dailyRows))
      parsed.agentDaily = dailyRows
      const ids = new Map(dailyRows.map((r) => [`${r.team}|${r.agentId}`, r.team]))
      parsed.summary = {
        agents: ids.size,
        internal: [...ids.values()].filter((t) => t === 'Internal').length,
        outsource: [...ids.values()].filter((t) => t === 'Outsource').length,
        days: new Set(dailyRows.map((r) => r.date)).size,
        rows: dailyRows.length,
      }
    }
    if (src.kind === 'mistake_report' && !dropdown) warnings.push('Dropdown tab not found: findings are linked to agents by name only')
    const count = (parsed.daily?.length ?? 0) + (parsed.agentWeekly?.length ?? 0) + (parsed.mistakes?.length ?? 0)
    const done = new Date().toISOString()
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO source_data (source_id, rows_json, warnings, row_count, synced_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(source_id) DO UPDATE SET rows_json = excluded.rows_json, warnings = excluded.warnings, row_count = excluded.row_count, synced_at = excluded.synced_at`,
      ).bind(id, JSON.stringify(parsed), JSON.stringify(warnings), count, done),
      env.DB.prepare(
        "UPDATE data_sources SET last_sync_at = ?, last_sync_error = NULL, spreadsheet_title = ?, status = CASE WHEN status = 'not_tested' THEN 'connected' ELSE status END WHERE id = ?",
      ).bind(done, meta.title, id),
      env.DB.prepare('INSERT INTO sync_log (source_id, started_at, finished_at, ok, trigger, row_count, message) VALUES (?, ?, ?, 1, ?, ?, ?)').bind(
        id,
        started,
        done,
        trigger,
        count,
        warnings.length ? `${warnings.length} data note(s)` : null,
      ),
    ])
    return { sourceId: id, ok: true, rows: count, warnings, message: `Read ${count} rows from ${months.length} month tabs` }
  } catch (e) {
    const message = e instanceof GoogleApiError || e instanceof GoogleConfigError ? e.message : 'Unexpected error while reading the sheet.'
    if (!(e instanceof GoogleApiError || e instanceof GoogleConfigError)) console.error('sync failed', id, e)
    const done = new Date().toISOString()
    await env.DB.batch([
      env.DB.prepare('UPDATE data_sources SET last_sync_error = ? WHERE id = ?').bind(message, id),
      env.DB.prepare('INSERT INTO sync_log (source_id, started_at, finished_at, ok, trigger, row_count, message) VALUES (?, ?, ?, 0, ?, 0, ?)').bind(id, started, done, trigger, message),
    ])
    return { sourceId: id, ok: false, rows: 0, warnings: [], message }
  }
}

async function enabledSources(env: Env): Promise<SourceRow[]> {
  const { results } = await env.DB.prepare('SELECT * FROM data_sources WHERE enabled = 1').all<SourceRow>()
  return results
}

function freshnessOf(sources: SourceRow[], hasData: boolean): Freshness {
  const synced = sources
    .map((s) => s.last_sync_at)
    .filter((x): x is string => !!x)
    .sort()
  const attempts = sources
    .map((s) => s.last_sync_attempt_at)
    .filter((x): x is string => !!x)
    .sort()
  // Sheets failing for the same reason are listed once: "Skill report, Mistake report: No access…"
  const byMessage = new Map<string, string[]>()
  for (const s of sources) if (s.last_sync_error) byMessage.set(s.last_sync_error, [...(byMessage.get(s.last_sync_error) ?? []), s.name])
  const errors = [...byMessage].map(([msg, names]) => (sources.length === names.length && names.length > 1 ? msg : `${names.join(', ')}: ${msg}`))
  const oldest = synced.length === sources.length ? synced[0] : null
  const lastError = errors.length ? errors.join(' · ') : null
  if (!hasData) return { status: 'none', lastSuccessfulSync: null, lastAttempt: attempts.at(-1) ?? null, lastError }
  const tooOld = !oldest || Date.now() - Date.parse(oldest) > STALE_HOURS * 3600_000
  return { status: lastError || tooOld ? 'stale' : 'cached', lastSuccessfulSync: oldest ?? synced[0] ?? null, lastAttempt: attempts.at(-1) ?? null, lastError }
}

/** The source to refresh in the background, if any is overdue. */
function overdue(sources: SourceRow[], autoSyncMinutes: number): SourceRow | null {
  if (autoSyncMinutes <= 0) return null // automatic refresh is off: only the Refresh button syncs
  const now = Date.now()
  const due = sources
    .filter((s) => !s.last_sync_at || now - Date.parse(s.last_sync_at) > autoSyncMinutes * 60_000)
    .filter((s) => !s.last_sync_attempt_at || now - Date.parse(s.last_sync_attempt_at) > RETRY_MINUTES * 60_000)
    .sort((a, b) => (a.last_sync_at ?? '').localeCompare(b.last_sync_at ?? ''))
  return due[0] ?? null
}

export const data = new Hono<AppEnv>()

/** Everything the dashboard shows, merged from the last good sync of each enabled source. */
data.get('/data', requirePermission('viewDashboard'), async (c) => {
  const sources = await enabledSources(c.env)
  const { results } = await c.env.DB.prepare('SELECT d.source_id, d.rows_json, d.warnings, s.name FROM source_data d JOIN data_sources s ON s.id = d.source_id WHERE s.enabled = 1').all<{
    source_id: string
    rows_json: string
    warnings: string
    name: string
  }>()

  const ds: Dataset = { daily: [], agentWeekly: [], mistakes: [], freshness: freshnessOf(sources, false), warnings: [] }
  for (const r of results) {
    const p = JSON.parse(r.rows_json) as Parsed
    if (p.daily) ds.daily.push(...p.daily)
    if (p.agentWeekly) ds.agentWeekly.push(...p.agentWeekly)
    if (p.agentDaily) (ds.agentDaily ??= []).push(...p.agentDaily)
    if (p.mistakes) ds.mistakes.push(...p.mistakes)
    for (const w of JSON.parse(r.warnings) as string[]) ds.warnings!.push({ source: r.source_id, message: w })
  }
  // Two chat reports for the same days (e.g. a sheet added twice by mistake) must not double count.
  const seen = new Set<string>()
  ds.daily = ds.daily.filter((d) => {
    const k = `${d.date}|${d.brand}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  // A PSD-ID used by a different person in another year (e.g. given to someone new) stays two agents.
  separateReusedIds(ds)
  ds.freshness = freshnessOf(sources, results.length > 0)

  const due = overdue(sources, (await loadSettings(c.env)).autoSyncMinutes)
  if (due) c.executionCtx.waitUntil(syncSource(c.env, due.id, 'auto').then(() => undefined))
  return c.json(ds)
})

/** Small status check the dashboard polls to know when to reload /api/data. */
data.get('/data/status', requirePermission('viewDashboard'), async (c) => {
  const sources = await enabledSources(c.env)
  const has = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM source_data d JOIN data_sources s ON s.id = d.source_id WHERE s.enabled = 1').first<{ n: number }>()
  const version = sources
    .map((s) => `${s.id}:${s.last_sync_at ?? ''}`)
    .sort()
    .join('|')
  const due = overdue(sources, (await loadSettings(c.env)).autoSyncMinutes)
  if (due) c.executionCtx.waitUntil(syncSource(c.env, due.id, 'auto').then(() => undefined))
  return c.json({ version, freshness: freshnessOf(sources, (has?.n ?? 0) > 0), sources: sources.map((s) => s.id) })
})

/** Refresh one source now (the Refresh button calls this for each enabled source). */
data.post('/sync/:id', requirePermission('runSync'), async (c) => {
  const result = await syncSource(c.env, c.req.param('id'), 'manual')
  return c.json(result, result.ok ? 200 : 502)
})

/** Recent sync history, newest first. */
data.get('/sync/log', requirePermission('viewLogs'), async (c) => {
  const { results } = await c.env.DB.prepare('SELECT l.*, s.name FROM sync_log l LEFT JOIN data_sources s ON s.id = l.source_id ORDER BY l.id DESC LIMIT 50').all()
  return c.json({ log: results })
})

export type { DataSource }
