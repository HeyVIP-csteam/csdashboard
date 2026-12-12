/**
 * ICX Automation — run engine.
 *
 * A run ("job") is a list of units: one day for the Daily chat report, one
 * week for the Skill report. Each API call does one small step of the oldest
 * running job, so no request comes near the Worker limits:
 *  - the page calls /api/icx/jobs/:id/step in a loop while an Owner watches
 *  - the hourly cron Worker calls /api/icx/cron, which starts the automatic
 *    run when it is due and then works through running jobs the same way
 * A run started by hand and left alone is finished by the next cron check.
 *
 * The reading and writing logic follows the team's Apps Scripts exactly.
 */
import {
  MONTH_ABBR,
  MONTH_FULL,
  SKILL_BLOCK_COLS,
  SKILL_FIRST_ROW,
  SKILL_LAST_ROW,
  buildApiMap,
  csatPattern,
  csatValue,
  dayRowMap,
  findAgent,
  findChatMonthTab,
  findSkillMonthTab,
  icxConfigWithDefaults,
  lastDataRow,
  missingForJob,
  numToCol,
  parseYmd,
  secToText,
  shortList,
  taipeiNow,
  weekRanges,
  weekSpan,
  ymd,
  addDays,
  type IcxConfig,
  type IcxJobKind,
  type IcxJobStatus,
  type IcxJobView,
  type IcxPreviewRow,
  type IcxSkillTarget,
  type IcxUnitView,
  type LeaderboardAgent,
  type Ymd,
} from '../shared/icx'
import type { Env } from './env'
import { GoogleApiError, GoogleConfigError, batchGetValues, batchUpdateValues, getSheetTabs, setNumberFormats, type SheetCell } from './google'
import { IcxError, fetchLeaderboard, fetchOverview, getToken, putSetting, slim } from './icxClient'
import { syncSource } from './sync'

// ─────────────────────────── state ───────────────────────────

interface DailyUnit extends IcxUnitView {
  date: string
  onlyBrands?: string[]
}

interface SkillUnit extends IcxUnitView {
  y: number
  m: number
  w: number
  force: boolean
  phase: 'whole' | 'days' | 'write'
  pendingDays: number[]
  tries: Record<number, number>
  notes: Record<number, string>
  /** Agents of the team group being loaded */
  agents: LeaderboardAgent[]
  span?: { start: number; end: number }
  /** Team groups to load: one per sheet team ('internal', 'outsource'; 'all' for a sheet covering every team) */
  groups?: string[]
  gi?: number
  agentsBy?: Record<string, LeaderboardAgent[]>
}

interface JobState {
  units: (DailyUnit | SkillUnit)[]
  skillTarget?: IcxSkillTarget
  written: string[]
  synced: boolean
  preview?: { columns: string[]; rows: IcxPreviewRow[] }
}

interface JobRow {
  id: string
  kind: IcxJobKind
  trigger: 'auto' | 'manual'
  dry_run: number
  status: IcxJobStatus
  label: string
  state_json: string
  message: string | null
  created_by: string | null
  created_at: string
  updated_at: string
  finished_at: string | null
  lease_until: string | null
}

export interface Runtime {
  lastAutoDate: string | null
  /** Last day of the Daily chat report the automatic run has taken on */
  lastAutoDaily: string | null
  /** Last Skill report week the automatic run has taken on, "y-m-w" */
  lastAutoWeek: string | null
  lastCronAt: string | null
  /** The whole-week leaderboard request timed out recently: go day by day until then (ms). */
  skipWholeUntil: number
}

const DAYS_IN_PARALLEL = 3
const SKIP_WHOLE_MS = 7 * 24 * 3600 * 1000
const LEASE_MS = 3 * 60 * 1000
const PREVIEW_LIMIT = 2000
const nowIso = () => new Date().toISOString()
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function loadConfig(env: Env): Promise<IcxConfig> {
  const r = await env.DB.prepare("SELECT value FROM settings WHERE key = 'icx'").first<{ value: string }>()
  try {
    return icxConfigWithDefaults(r ? JSON.parse(r.value) : null)
  } catch {
    return icxConfigWithDefaults(null)
  }
}

export async function loadRuntime(env: Env): Promise<Runtime> {
  const r = await env.DB.prepare("SELECT value FROM settings WHERE key = 'icx_runtime'").first<{ value: string }>()
  const base: Runtime = { lastAutoDate: null, lastAutoDaily: null, lastAutoWeek: null, lastCronAt: null, skipWholeUntil: 0 }
  try {
    return { ...base, ...(r ? JSON.parse(r.value) : {}) }
  } catch {
    return base
  }
}

async function saveRuntime(env: Env, patch: Partial<Runtime>): Promise<void> {
  await putSetting(env, 'icx_runtime', JSON.stringify({ ...(await loadRuntime(env)), ...patch }))
}

function toView(row: JobRow, withPreview = false): IcxJobView {
  const st = JSON.parse(row.state_json) as JobState
  return {
    id: row.id,
    kind: row.kind,
    trigger: row.trigger,
    dryRun: row.dry_run === 1,
    status: row.status,
    label: row.label,
    units: st.units.map((u) => ({ key: u.key, label: u.label, state: u.state, text: u.text, failedBrands: (u as DailyUnit).failedBrands })),
    message: row.message,
    preview: withPreview ? st.preview : undefined,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
    createdBy: row.created_by,
  }
}

export async function getJob(env: Env, id: string, withPreview = false): Promise<IcxJobView | null> {
  const row = await env.DB.prepare('SELECT * FROM icx_jobs WHERE id = ?').bind(id).first<JobRow>()
  return row ? toView(row, withPreview) : null
}

export async function activeJob(env: Env): Promise<IcxJobView | null> {
  const row = await env.DB.prepare("SELECT * FROM icx_jobs WHERE status = 'running' ORDER BY created_at LIMIT 1").first<JobRow>()
  return row ? toView(row) : null
}

export async function jobHistory(env: Env, limit = 30): Promise<IcxJobView[]> {
  const { results } = await env.DB.prepare('SELECT * FROM icx_jobs ORDER BY created_at DESC LIMIT ?').bind(limit).all<JobRow>()
  return results.map((r) => toView(r))
}

// ─────────────────────────── creating runs ───────────────────────────

export interface NewJob {
  kind: IcxJobKind
  trigger: 'auto' | 'manual'
  dryRun: boolean
  label: string
  dates?: string[]
  onlyBrands?: Record<string, string[]>
  weeks?: { y: number; m: number; w: number; force: boolean }[]
  skillTarget?: IcxSkillTarget
  createdBy: string | null
}

export async function createJob(env: Env, j: NewJob): Promise<IcxJobView> {
  const units: (DailyUnit | SkillUnit)[] =
    j.kind === 'daily'
      ? (j.dates ?? []).map((date) => {
          const t = parseYmd(date)!
          const only = j.onlyBrands?.[date]
          return { key: date, date, label: `${MONTH_ABBR[t.m - 1]} ${t.d}`, state: 'waiting', text: only?.length ? `retry: ${only.join(', ')}` : 'waiting', onlyBrands: only }
        })
      : (j.weeks ?? []).map(({ y, m, w, force }) => {
          const r = weekRanges(y, m)[w - 1]
          return {
            key: `${y}-${m}-${w}`,
            label: `${MONTH_ABBR[m - 1]} Week ${w} (${r.start}-${r.end})`,
            state: 'waiting',
            text: 'waiting',
            y,
            m,
            w,
            force,
            phase: 'whole',
            pendingDays: [],
            tries: {},
            notes: {},
            agents: [],
          }
        })
  const state: JobState = { units, skillTarget: j.skillTarget, written: [], synced: false }
  const id = crypto.randomUUID()
  const now = nowIso()
  await env.DB.prepare(`INSERT INTO icx_jobs (id, kind, trigger, dry_run, status, label, state_json, message, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'running', ?, ?, NULL, ?, ?, ?)`)
    .bind(id, j.kind, j.trigger, j.dryRun ? 1 : 0, j.label, JSON.stringify(state), j.createdBy, now, now)
    .run()
  return (await getJob(env, id))!
}

/** The week that ended most recently before today: on the 8th → Week 1, 15th → Week 2, 22nd → Week 3, 1st → last month's Week 4. */
export function lastFinishedWeek(today: Ymd): { y: number; m: number; w: number } {
  if (today.d >= 22) return { y: today.y, m: today.m, w: 3 }
  if (today.d >= 15) return { y: today.y, m: today.m, w: 2 }
  if (today.d >= 8) return { y: today.y, m: today.m, w: 1 }
  const p = addDays({ y: today.y, m: today.m, d: 1 }, -1)
  return { y: p.y, m: p.m, w: 4 }
}

const MAX_CATCH_UP_DAYS = 7

/**
 * The automatic run, once a day at the hour set by an Owner (Taipei time):
 *  - Daily chat report: the day before (2nd → the 1st's numbers, 3rd → the 2nd's, …)
 *  - Skill report: only when a week has just finished — the 8th writes Week 1 (1-7), the 15th
 *    Week 2, the 22nd Week 3 and the 1st of the next month Week 4 (22-end).
 * If a run was missed (e.g. the cron Worker was down), the next run catches up: days not written
 * yet (up to 7) and the last finished week if it was not written yet.
 */
export async function startAutoRunIfDue(env: Env, at = new Date()): Promise<string[]> {
  const cfg = await loadConfig(env)
  const rt = await loadRuntime(env)
  const now = taipeiNow(at)
  const today = ymd(now.y, now.m, now.d)
  if (!cfg.autoEnabled || now.h < cfg.autoHour || rt.lastAutoDate === today) return []
  if (!(await env.DB.prepare("SELECT value FROM settings WHERE key = 'icx_login'").first())) return []
  const patch: Partial<Runtime> = { lastAutoDate: today }
  const started: string[] = []

  if (!missingForJob(cfg, 'daily').length) {
    const yesterday = addDays(now, -1)
    const last = rt.lastAutoDaily ? parseYmd(rt.lastAutoDaily) : null
    const dates: string[] = []
    for (let i = MAX_CATCH_UP_DAYS - 1; i >= 0; i--) {
      const t = addDays(yesterday, -i)
      if (last && ymd(t.y, t.m, t.d) <= rt.lastAutoDaily!) continue
      if (!last && i > 0) continue // first automatic run: just yesterday
      dates.push(ymd(t.y, t.m, t.d))
    }
    if (dates.length) {
      const label = dates.length === 1 ? `${MONTH_ABBR[yesterday.m - 1]} ${yesterday.d}, ${yesterday.y}` : `${dates[0]} to ${dates.at(-1)} (catching up)`
      started.push((await createJob(env, { kind: 'daily', trigger: 'auto', dryRun: false, label, dates, createdBy: null })).id)
      patch.lastAutoDaily = dates.at(-1)!
    }
  }

  if (!missingForJob(cfg, 'skill').length) {
    const wk = lastFinishedWeek(now)
    const key = `${wk.y}-${wk.m}-${wk.w}`
    if (rt.lastAutoWeek !== key) {
      const r = weekRanges(wk.y, wk.m)[wk.w - 1]
      const label = `${MONTH_ABBR[wk.m - 1]} Week ${wk.w} (${r.start}-${r.end}), ${wk.y}`
      started.push((await createJob(env, { kind: 'skill', trigger: 'auto', dryRun: false, label, weeks: [{ ...wk, force: true }], skillTarget: 'both', createdBy: null })).id)
      patch.lastAutoWeek = key
    }
  }
  await saveRuntime(env, patch)
  return started
}

// ─────────────────────────── targets (Data Sources) ───────────────────────────

interface TargetSource {
  id: string
  name: string
  spreadsheet_id: string
  team: string
  year: number
}

async function targetsFor(env: Env, kind: IcxJobKind, year: number, skillTarget: IcxSkillTarget = 'both'): Promise<TargetSource[]> {
  const sk = kind === 'daily' ? 'chat_report' : 'skill_report'
  const { results } = await env.DB.prepare('SELECT id, name, spreadsheet_id, team, year FROM data_sources WHERE enabled = 1 AND kind = ? AND year = ? ORDER BY team, name')
    .bind(sk, year)
    .all<TargetSource>()
  if (kind === 'daily' || skillTarget === 'both') return results
  return results.filter((s) => s.team === skillTarget)
}

const teamLabel = (s: TargetSource) => (s.team === 'internal' ? 'Internal' : s.team === 'outsource' ? 'Outsource' : s.name)
const quote = (tab: string) => `'${tab.replace(/'/g, "''")}'`

function friendly(e: unknown): string {
  if (e instanceof IcxError || e instanceof GoogleApiError || e instanceof GoogleConfigError) return e.message
  console.error('ICX run error', e)
  return 'Unexpected error'
}

// ─────────────────────────── Daily chat report (BotAgentReport) ───────────────────────────

async function runDailyUnit(env: Env, cfg: IcxConfig, st: JobState, u: DailyUnit, dryRun: boolean): Promise<void> {
  const t = parseYmd(u.date)!
  const targets = await targetsFor(env, 'daily', t.y)
  if (!targets.length) {
    u.state = 'failed'
    u.text = `No enabled "Weekly & monthly chat report" for ${t.y} in Data Sources`
    return
  }
  const brands = cfg.brands.filter((b) => !u.onlyBrands?.length || u.onlyBrands.includes(b.name))

  // Agent / Bot counts for every brand, in parallel; up to 3 attempts (ICX "too many requests" → wait longer).
  const got: Record<string, { agent: number; bot: number }> = {}
  const lastErr: Record<string, string> = {}
  let pending = brands
  let token = await getToken(env, cfg)
  let refreshed = false
  for (let attempt = 1; attempt <= 3 && pending.length; attempt++) {
    if (attempt > 1) await sleep((Object.values(lastErr).some((m) => m.includes('429')) ? 15000 : 5000) * (attempt - 1))
    const res = await Promise.allSettled(pending.map((b) => fetchOverview(cfg, token, u.date, b.botId)))
    const retry: typeof pending = []
    let auth = false
    res.forEach((r, i) => {
      const b = pending[i]
      if (r.status === 'fulfilled') got[b.name] = r.value
      else {
        const e = r.reason
        if (e instanceof IcxError && e.kind === 'forbidden') throw e
        if (e instanceof IcxError && e.kind === 'auth') auth = true
        lastErr[b.name] = e instanceof IcxError && e.status ? String(e.status) : 'error'
        retry.push(b)
      }
    })
    if (auth) {
      if (refreshed) throw new IcxError('ICX token invalid or expired (401). Check the ICX login.', 'auth', 401)
      token = await getToken(env, cfg, true)
      refreshed = true
    }
    pending = retry
  }

  for (const src of targets) {
    const tabs = await getSheetTabs(env.GOOGLE_SA_KEY, src.spreadsheet_id)
    const tab = findChatMonthTab(
      tabs.tabs.map((x) => x.title),
      t.m,
      t.y,
    )
    if (!tab) throw new IcxError(`Month sheet not found for ${MONTH_FULL[t.m - 1]} in ${src.name}. Name the tab "${MONTH_ABBR[t.m - 1]}" or "${MONTH_FULL[t.m - 1]}".`, 'sheet')
    const [colA] = await batchGetValues(env.GOOGLE_SA_KEY, src.spreadsheet_id, [`${quote(tab)}!A1:A60`])
    const row = dayRowMap((colA?.values ?? []).map((r) => r[0]))[t.d]
    if (!row) throw new IcxError(`Row "Day -${t.d}" not found in sheet ${tab} of ${src.name}.`, 'sheet')
    const ok = brands.filter((b) => got[b.name])
    if (dryRun) {
      const cur = await batchGetValues(
        env.GOOGLE_SA_KEY,
        src.spreadsheet_id,
        ok.flatMap((b) => [`${quote(tab)}!${b.agentCol}${row}`, `${quote(tab)}!${b.botCol}${row}`]),
      )
      ok.forEach((b, i) => {
        const cell = (k: number) => (cur[k]?.values?.[0]?.[0] ?? null) as string | number | null
        st.preview!.rows.push({ sheet: src.name, where: u.date, name: b.name, current: [cell(i * 2), cell(i * 2 + 1)], next: [got[b.name].agent, got[b.name].bot] })
      })
    } else {
      // Each brand cell is written on its own range, so formula columns in between are never touched.
      await batchUpdateValues(
        env.GOOGLE_SA_KEY,
        src.spreadsheet_id,
        ok.flatMap((b) => [
          { range: `${quote(tab)}!${b.agentCol}${row}`, values: [[got[b.name].agent]] },
          { range: `${quote(tab)}!${b.botCol}${row}`, values: [[got[b.name].bot]] },
        ]),
      )
      if (ok.length && !st.written.includes(src.id)) st.written.push(src.id)
    }
  }

  const failed = brands.filter((b) => !got[b.name]).map((b) => b.name)
  u.text = brands.map((b) => (got[b.name] ? `${b.name} ${got[b.name].agent}/${got[b.name].bot}` : `${b.name} ❌${lastErr[b.name] ?? ''}`)).join(' · ')
  u.failedBrands = failed.length ? failed : undefined
  u.state = !failed.length ? 'ok' : failed.length === brands.length ? 'failed' : 'warn'
}

// ─────────────────────────── Skill report (WeeklyReport) ───────────────────────────

interface SheetWeek {
  src: TargetSource
  tab: string
  sheetId: number
  ab: unknown[][]
  block: unknown[][]
}

async function readSheetWeek(env: Env, src: TargetSource, m: number, w: number): Promise<SheetWeek> {
  const meta = await getSheetTabs(env.GOOGLE_SA_KEY, src.spreadsheet_id)
  const tabTitle = findSkillMonthTab(
    meta.tabs.map((x) => x.title),
    m,
  )
  if (!tabTitle) throw new IcxError(`Sheet not found: ${MONTH_ABBR[m - 1]} in ${src.name}`, 'sheet')
  const col = SKILL_BLOCK_COLS[w - 1]
  const [ab, block] = await batchGetValues(env.GOOGLE_SA_KEY, src.spreadsheet_id, [
    `${quote(tabTitle)}!A${SKILL_FIRST_ROW}:B${SKILL_LAST_ROW}`,
    `${quote(tabTitle)}!${numToCol(col)}${SKILL_FIRST_ROW}:${numToCol(col + 4)}${SKILL_LAST_ROW}`,
  ])
  return { src, tab: tabTitle, sheetId: meta.tabs.find((x) => x.title === tabTitle)!.sheetId, ab: (ab?.values ?? []) as unknown[][], block: (block?.values ?? []) as unknown[][] }
}

/** A finished week (ended 2+ days ago) whose Total Chat column already has numbers. */
function weekIsFilled(sw: SheetWeek, y: number, m: number, span: { start: number; end: number }, rangeEnd: number, today: Ymd): boolean {
  if (span.end !== rangeEnd) return false
  const days = (Date.UTC(today.y, today.m - 1, today.d) - Date.UTC(y, m - 1, span.end)) / 86_400_000
  if (days < 2) return false // keep refreshing for 2 days
  const n = lastDataRow(sw.ab) - SKILL_FIRST_ROW + 1
  for (let r = 0; r < n; r++) {
    const v = sw.block[r]?.[0]
    if (v !== '' && v !== null && v !== undefined) return true
  }
  return false
}

interface WeekWrite {
  matched: number
  rowCount: number
  zeroRows: string[]
  ambiguous: string[]
  used: Set<string>
}

async function writeSheetWeek(env: Env, cfg: IcxConfig, st: JobState, sw: SheetWeek, u: SkillUnit, dryRun: boolean, map: ReturnType<typeof buildApiMap>): Promise<WeekWrite> {
  const col = SKILL_BLOCK_COLS[u.w - 1]
  const range = weekRanges(u.y, u.m)[u.w - 1]
  const last = lastDataRow(sw.ab)
  const n = last - SKILL_FIRST_ROW + 1
  const res: WeekWrite = { matched: 0, rowCount: 0, zeroRows: [], ambiguous: [], used: new Set() }
  const rows: { row: number; values: SheetCell[] }[] = []
  for (let r = 0; r < n; r++) {
    const id = String(sw.ab[r]?.[0] ?? '').trim()
    const name = String(sw.ab[r]?.[1] ?? '').trim()
    if (!id && !name) continue // empty row → left as is
    res.rowCount++
    const found = findAgent(map, name, cfg.aliases)
    let values: SheetCell[]
    if (found.stats) {
      res.matched++
      for (const [k, s] of map.byName) if (s === found.stats) res.used.add(k)
      const s = found.stats
      values = [s.total, secToText(s.frt), secToText(s.mrt), secToText(s.aht), csatValue(s.csat, cfg.csatDisplay)]
    } else {
      if (found.ambiguous) res.ambiguous.push(name)
      else res.zeroRows.push(name) // backup agent / not online → 0
      values = [0, '0m 0s', '0m 0s', '0m 0s', 0]
    }
    rows.push({ row: SKILL_FIRST_ROW + r, values })
    if (dryRun && st.preview!.rows.length < PREVIEW_LIMIT) {
      const cur = sw.block[r] ?? []
      st.preview!.rows.push({
        sheet: sw.src.name,
        where: `Week ${u.w} (${u.span!.start}-${u.span!.end})`,
        name,
        current: [0, 1, 2, 3, 4].map((k) => (cur[k] ?? null) as string | number | null),
        next: values as (string | number)[],
      })
    }
  }
  if (dryRun || !n) return res

  const colL = numToCol(col)
  const endL = numToCol(col + 4)
  await setNumberFormats(env.GOOGLE_SA_KEY, sw.src.spreadsheet_id, [
    { sheetId: sw.sheetId, startRow: SKILL_FIRST_ROW - 1, endRow: last, startCol: col, endCol: col + 3, format: { type: 'TEXT' } }, // FRT / MRT / AHT = plain text
    { sheetId: sw.sheetId, startRow: SKILL_FIRST_ROW - 1, endRow: last, startCol: col + 3, endCol: col + 4, format: { type: 'PERCENT', pattern: csatPattern(cfg.csatDisplay) } },
  ])
  // Contiguous agent rows are written together; empty rows in between are not touched.
  const data: { range: string; values: SheetCell[][] }[] = [{ range: `${quote(sw.tab)}!${colL}1`, values: [[`Week-${u.w} (${range.start}-${range.end})`]] }]
  for (let i = 0; i < rows.length;) {
    let j = i
    while (j + 1 < rows.length && rows[j + 1].row === rows[j].row + 1) j++
    data.push({ range: `${quote(sw.tab)}!${colL}${rows[i].row}:${endL}${rows[j].row}`, values: rows.slice(i, j + 1).map((r) => r.values) })
    i = j + 1
  }
  await batchUpdateValues(env.GOOGLE_SA_KEY, sw.src.spreadsheet_id, data)
  if (!st.written.includes(sw.src.id)) st.written.push(sw.src.id)
  return res
}

const GROUP_LABEL: Record<string, string> = { internal: 'Internal', outsource: 'Outsource', all: 'All teams' }

/** ICX teams whose numbers go to a sheet of this team (as set in the page: team → Internal / Outsource). */
const teamsForGroup = (cfg: IcxConfig, group: string) => (group === 'all' ? cfg.teams : cfg.teams.filter((t) => t.sheet === group))

async function runSkillUnit(env: Env, cfg: IcxConfig, st: JobState, u: SkillUnit, dryRun: boolean, trigger: 'auto' | 'manual'): Promise<void> {
  const today = taipeiNow()

  if (!u.groups) {
    const span = weekSpan(u.y, u.m, u.w, today)
    if (!span) {
      u.state = 'skipped'
      u.text = 'not started yet'
      return
    }
    u.span = { start: span.start, end: span.end }
    const r = weekRanges(u.y, u.m)[u.w - 1]
    u.label = `${MONTH_ABBR[u.m - 1]} Week ${u.w} (${span.start}-${span.end})`
    const targets = await targetsFor(env, 'skill', u.y, st.skillTarget)
    if (!targets.length) {
      u.state = 'failed'
      u.text = `No enabled Skill report for ${u.y} in Data Sources`
      return
    }
    const groups = [...new Set(targets.map((t) => (t.team === 'internal' || t.team === 'outsource' ? t.team : 'all')))]
    const empty = groups.filter((g) => !teamsForGroup(cfg, g).length)
    if (empty.length) {
      u.state = 'failed'
      u.text = `No ICX team is set to write to ${empty.map((g) => GROUP_LABEL[g]).join(' / ')} — choose it in Settings → ICX teams`
      return
    }
    if (trigger === 'manual' && !u.force) {
      const sheets = await Promise.all(targets.map((t) => readSheetWeek(env, t, u.m, u.w)))
      if (sheets.every((sw) => weekIsFilled(sw, u.y, u.m, span, r.end, today))) {
        u.state = 'skipped'
        u.text = 'already filled (finished week, skipped) — tick "Re-run filled weeks" to write it again'
        return
      }
    }
    u.groups = groups
    u.gi = 0
    u.agentsBy = {}
    u.phase = 'whole'
  }

  const span = u.span!
  const allDays = () => Array.from({ length: span.end - span.start + 1 }, (_, i) => span.start + i)
  const group = u.groups[u.gi ?? 0]
  const gcfg: IcxConfig = { ...cfg, teams: teamsForGroup(cfg, group) }
  const prefix = u.groups.length > 1 ? `${GROUP_LABEL[group]}: ` : ''
  let calledIcx = false

  if (u.phase === 'whole') {
    const rt = await loadRuntime(env)
    if (span.start === span.end || Date.now() < rt.skipWholeUntil) {
      u.phase = 'days'
      u.pendingDays = allDays()
      u.tries = {}
      u.notes = { 0: span.start === span.end ? '' : 'day by day (ICX is too slow for a whole week)' }
    } else {
      calledIcx = true
      const load = async (force: boolean) => slim(await fetchLeaderboard(gcfg, await getToken(env, cfg, force), ymd(u.y, u.m, span.start), ymd(u.y, u.m, span.end)))
      try {
        u.agents = await load(false)
        u.phase = 'write'
      } catch (e) {
        if (e instanceof IcxError && e.kind === 'auth') {
          u.agents = await load(true)
          u.phase = 'write'
        } else if (e instanceof IcxError && e.kind === 'timeout') {
          await saveRuntime(env, { skipWholeUntil: Date.now() + SKIP_WHOLE_MS })
          u.phase = 'days'
          u.pendingDays = allDays()
          u.tries = {}
          u.notes = { 0: 'whole week timed out → day by day' }
          u.state = 'running'
          u.text = `${prefix}${u.notes[0]} · 0/${u.pendingDays.length} days`
          return
        } else throw e
      }
    }
  }

  if (u.phase === 'days' && !calledIcx) {
    const batch = u.pendingDays.slice(0, DAYS_IN_PARALLEL)
    if (batch.some((d) => (u.tries[d] ?? 0) > 0)) await sleep(5000)
    const run = async (force: boolean) => {
      const tk = await getToken(env, cfg, force)
      return Promise.allSettled(batch.map((d) => fetchLeaderboard(gcfg, tk, ymd(u.y, u.m, d), ymd(u.y, u.m, d))))
    }
    let res = await run(false)
    if (res.some((r) => r.status === 'rejected' && r.reason instanceof IcxError && r.reason.kind === 'auth')) res = await run(true)
    for (let i = 0; i < batch.length; i++) {
      const d = batch[i]
      const r = res[i]
      if (r.status === 'fulfilled') {
        u.agents.push(...slim(r.value))
        u.pendingDays = u.pendingDays.filter((x) => x !== d)
      } else if (r.reason instanceof IcxError && r.reason.kind === 'timeout') {
        u.tries[d] = (u.tries[d] ?? 0) + 1
        if (u.tries[d] >= 3) {
          u.state = 'failed'
          u.text = `${prefix}Day ${d}: ICX timed out 3× (over 30 s each) — Retry later`
          return
        }
      } else throw r.reason
    }
    const total = span.end - span.start + 1
    if (u.pendingDays.length) {
      u.state = 'running'
      u.text = `${prefix}${u.notes[0] ? `${u.notes[0]} · ` : ''}${total - u.pendingDays.length}/${total} days loaded`
      return
    }
    u.phase = 'write'
  }

  if (u.phase === 'write') {
    // This team group is loaded; load the next group before writing anything.
    u.agentsBy![group] = u.agents
    u.agents = []
    if ((u.gi ?? 0) + 1 < u.groups.length) {
      u.gi = (u.gi ?? 0) + 1
      u.phase = 'whole'
      u.state = 'running'
      u.text = `${GROUP_LABEL[group]} loaded · loading ${GROUP_LABEL[u.groups[u.gi]]}…`
      return
    }

    const targets = await targetsFor(env, 'skill', u.y, st.skillTarget)
    const parts: string[] = []
    let warn = false
    for (const g of u.groups) {
      const map = buildApiMap(u.agentsBy![g] ?? [])
      const used = new Set<string>()
      for (const src of targets.filter((t) => (t.team === 'internal' || t.team === 'outsource' ? t.team : 'all') === g)) {
        const sw = await readSheetWeek(env, src, u.m, u.w)
        const r = await writeSheetWeek(env, cfg, st, sw, u, dryRun, map)
        r.used.forEach((k) => used.add(k))
        const p = [`matched ${r.matched}/${r.rowCount}`]
        if (r.zeroRows.length) p.push(`0-filled: ${shortList(r.zeroRows)}`)
        if (r.ambiguous.length) {
          p.push(`⚠️ same name in ICX: ${shortList(r.ambiguous)}`)
          warn = true
        }
        parts.push(`${teamLabel(src)}: ${p.join(' · ')}`)
      }
      const unused = [...map.byName.entries()].filter(([k, s]) => !used.has(k) && s.total > 0).map(([, s]) => s.name)
      if (unused.length) {
        parts.push(
          `⚠️ in ICX ${teamsForGroup(cfg, g)
            .map((t) => t.name)
            .join(' + ')} but not in the ${GROUP_LABEL[g]} sheet: ${shortList(unused)}`,
        )
        warn = true
      }
      if (!map.csatKey && (u.agentsBy![g] ?? []).length) {
        parts.push(`⚠️ CSAT not found (${GROUP_LABEL[g]})`)
        warn = true
      }
    }
    u.agentsBy = {} // no longer needed; keeps the stored run small
    u.state = warn ? 'warn' : 'ok'
    u.text = parts.join(' | ') || 'no sheet rows'
  }
}

// ─────────────────────────── stepping ───────────────────────────

/** Does one step of a job. Returns the job (unchanged if another request holds it). */
export async function stepJob(env: Env, id: string): Promise<IcxJobView | null> {
  const now = Date.now()
  const lease = await env.DB.prepare("UPDATE icx_jobs SET lease_until = ? WHERE id = ? AND status = 'running' AND (lease_until IS NULL OR lease_until < ?)")
    .bind(new Date(now + LEASE_MS).toISOString(), id, new Date(now).toISOString())
    .run()
  if (!lease.meta.changes) return getJob(env, id)

  const row = (await env.DB.prepare('SELECT * FROM icx_jobs WHERE id = ?').bind(id).first<JobRow>())!
  const st = JSON.parse(row.state_json) as JobState
  const dryRun = row.dry_run === 1
  if (dryRun && !st.preview) st.preview = { columns: row.kind === 'daily' ? ['Agent', 'Bot'] : ['Total Chat', 'FRT', 'MRT', 'AHT', 'CSAT'], rows: [] }
  const cfg = await loadConfig(env)
  let status: IcxJobStatus = 'running'
  let message: string | null = row.message

  const unit = st.units.find((u) => u.state === 'waiting' || u.state === 'running')
  if (unit) {
    unit.state = 'running'
    try {
      const missing = missingForJob(cfg, row.kind)
      if (missing.length) throw new IcxError(`Fill in ${missing.join(', ')} in ICX Automation first.`, 'config')
      if (row.kind === 'daily') await runDailyUnit(env, cfg, st, unit as DailyUnit, dryRun)
      else await runSkillUnit(env, cfg, st, unit as SkillUnit, dryRun, row.trigger)
    } catch (e) {
      unit.state = 'failed'
      unit.text = friendly(e)
      // A login, permission or set-up problem fails the rest too — there is no point going on.
      if (e instanceof IcxError && (e.kind === 'auth' || e.kind === 'forbidden' || e.kind === 'config')) {
        for (const u of st.units) {
          if (u.state !== 'waiting') continue
          u.state = 'failed'
          u.text = 'not run'
        }
        message = unit.text
      }
    }
  } else if (!dryRun && !st.synced && st.written.length) {
    // Everything written: re-read those sheets so the dashboard shows the new numbers at once.
    for (const sid of st.written) await syncSource(env, sid, 'auto')
    st.synced = true
  } else {
    const counted = st.units.filter((u) => u.state !== 'skipped')
    const bad = counted.filter((u) => u.state === 'failed').length
    const some = counted.filter((u) => u.state === 'warn' && (u as DailyUnit).failedBrands?.length).length // a day with failed brands
    status = bad + some === 0 ? 'done' : bad === counted.length ? 'failed' : 'partial'
    if (!message) message = bad + some ? `${bad + some} of ${counted.length} ${row.kind === 'daily' ? 'day(s)' : 'week(s)'} need a retry` : dryRun ? 'Test finished — nothing was written' : 'Finished'
  }

  const t = nowIso()
  await env.DB.prepare('UPDATE icx_jobs SET state_json = ?, status = ?, message = ?, updated_at = ?, finished_at = ?, lease_until = NULL WHERE id = ?')
    .bind(JSON.stringify(st), status, message, t, status === 'running' ? null : t, id)
    .run()
  return getJob(env, id, true)
}

export async function cancelJob(env: Env, id: string): Promise<void> {
  const t = nowIso()
  await env.DB.prepare("UPDATE icx_jobs SET status = 'cancelled', message = 'Stopped by an Owner', finished_at = ?, updated_at = ?, lease_until = NULL WHERE id = ? AND status = 'running'")
    .bind(t, t, id)
    .run()
}

/** Old finished runs are trimmed so the table stays small. */
export async function trimHistory(env: Env): Promise<void> {
  await env.DB.prepare("DELETE FROM icx_jobs WHERE status != 'running' AND id NOT IN (SELECT id FROM icx_jobs ORDER BY created_at DESC LIMIT 200)").run()
}
