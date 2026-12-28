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
  norm,
  numToCol,
  parseYmd,
  secToText,
  shortList,
  taipeiNow,
  lastFinishedWeek,
  weekRanges,
  weekSpan,
  ymd,
  addDays,
  dayBlocks,
  matchIcxToSheet,
  FIELD_TOTAL_CHAT,
  type IcxChange,
  type SheetAgent,
  type IcxConfig,
  type IcxJobKind,
  type IcxJobStatus,
  type IcxJobView,
  type IcxPreviewRow,
  type IcxSkillTarget,
  type IcxUnitView,
  type SheetCoverage,
  type LeaderboardAgent,
  type Ymd,
} from '../shared/icx'
import type { Env } from './env'
import { GoogleApiError, GoogleConfigError, batchGetValues, batchUpdateValues, getSheetTabs, setNumberFormats, type SheetCell } from './google'
import { IcxError, fetchLeaderboard, fetchOverview, getToken, putSetting, slim } from './icxClient'
import { syncSource } from './sync'
import { normId } from '../shared/parsers'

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
  /** Sheet groups that have no Google Sheet for this year (not written) */
  missing?: string[]
  /** Whole-week attempts of the group being loaded */
  wholeTries?: number
  /** ICX too slow: rounds paused so far, and when to try again */
  rounds?: number
  retryAt?: string
  /** Groups whose week had to be loaded day by day (times are averages of days) */
  approx?: string[]
}

/** Daily Skill report (2027 layout): one day written (or, in a weekly check, read again and corrected). */
interface DayRowsUnit extends IcxUnitView {
  mode: 'day'
  date: string
  /** Part of a weekly check: compare with the sheet and correct */
  check: boolean
  week: string // "y-m-w"
  groups?: string[]
  gi?: number
  agentsBy?: Record<string, LeaderboardAgent[]>
  tries?: number
  rounds?: number
  retryAt?: string
  /** Chats of every ICX agent that day (for the whole-week check) */
  icxTotal?: number
}

/** Daily Skill report: the week is complete once every day was checked; ICX's whole-week total is compared. */
interface WeekDoneUnit extends IcxUnitView {
  mode: 'weekdone'
  y: number
  m: number
  w: number
  week: string
  gi?: number
  wholeTotal?: number
  skippedWhole?: boolean
}

type AnyUnit = DailyUnit | SkillUnit | DayRowsUnit | WeekDoneUnit

interface JobState {
  units: AnyUnit[]
  changes?: IcxChange[]
  changeCount?: number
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
  /** First day / week waiting because its year's Google Sheet is not connected */
  waitingDaily?: string | null
  waitingWeek?: string | null
  /** Daily Skill report: last day the automatic run has written */
  lastAutoSkillDay?: string | null
  /** Daily Skill report: weeks whose check did not complete, checked again by the next automatic run */
  openWeeks?: string[]
  lastCronAt: string | null
}

const DAYS_IN_PARALLEL = 2 // gentle on ICX: each day can take it 20–30 s
const WHOLE_TRIES = 3
const DAY_TRIES = 4
const DAY_WAITS = [0, 5000, 15000, 30000] // before the 1st, 2nd, 3rd, 4th try of a day
const PAUSE_MS = 10 * 60_000 // ICX still too slow: wait this long, then try again
const PAUSE_ROUNDS = 3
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
  const base: Runtime = { lastAutoDate: null, lastAutoDaily: null, lastAutoWeek: null, lastCronAt: null }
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
    units: st.units.map((u) => ({ key: u.key, label: u.label, state: u.state, text: u.text, failedBrands: (u as DailyUnit).failedBrands, retryAt: (u as SkillUnit).retryAt })),
    message: row.message,
    preview: withPreview ? st.preview : undefined,
    changes: withPreview ? st.changes : undefined,
    changeCount: st.changeCount,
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
  /** Daily Skill report: day writes and weekly checks (see dayUnits / weekCheckUnits) */
  units?: AnyUnit[]
  createdBy: string | null
}

const wkOf = (y: number, m: number, d: number) => `${y}-${m}-${d <= 7 ? 1 : d <= 14 ? 2 : d <= 21 ? 3 : 4}`

/** Daily Skill report: write these days. */
export function dayUnits(dates: string[]): DayRowsUnit[] {
  return dates.map((date) => {
    const t = parseYmd(date)!
    return { key: `d:${date}`, mode: 'day', date, check: false, week: wkOf(t.y, t.m, t.d), label: `${MONTH_ABBR[t.m - 1]} ${t.d}`, state: 'waiting', text: 'waiting' }
  })
}

/** Daily Skill report: weekly check — read every day of the week again, fill / correct, then complete the week. */
export function weekCheckUnits(y: number, m: number, w: number, upTo?: Ymd): AnyUnit[] {
  const r = weekRanges(y, m)[w - 1]
  const last = upTo && upTo.y === y && upTo.m === m ? Math.min(r.end, upTo.d) : r.end
  const days: AnyUnit[] = []
  for (let d = r.start; d <= last; d++) {
    const date = ymd(y, m, d)
    days.push({ key: `c:${date}`, mode: 'day', date, check: true, week: `${y}-${m}-${w}`, label: `${MONTH_ABBR[m - 1]} ${d} · check`, state: 'waiting', text: 'waiting' } as DayRowsUnit)
  }
  if (last === r.end)
    days.push({
      key: `w:${y}-${m}-${w}`,
      mode: 'weekdone',
      y,
      m,
      w,
      week: `${y}-${m}-${w}`,
      label: `${MONTH_ABBR[m - 1]} Week ${w} (${r.start}-${r.end}) complete`,
      state: 'waiting',
      text: 'waiting',
    } as WeekDoneUnit)
  return days
}

export async function createJob(env: Env, j: NewJob): Promise<IcxJobView> {
  const units: AnyUnit[] = j.units
    ? j.units
    : j.kind === 'daily'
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

export { lastFinishedWeek }

const MAX_CATCH_UP_DAYS = 31
const MAX_CATCH_UP_WEEKS = 8

function nextWeek(k: { y: number; m: number; w: number }) {
  if (k.w < 4) return { ...k, w: k.w + 1 }
  return k.m < 12 ? { y: k.y, m: k.m + 1, w: 1 } : { y: k.y + 1, m: 1, w: 1 }
}
function prevWeek(k: { y: number; m: number; w: number }) {
  if (k.w > 1) return { ...k, w: k.w - 1 }
  return k.m > 1 ? { y: k.y, m: k.m - 1, w: 4 } : { y: k.y - 1, m: 12, w: 4 }
}
const weekKey = (k: { y: number; m: number; w: number }) => `${k.y}-${k.m}-${k.w}`
const parseWeekKey = (s: string | null) => {
  const [y, m, w] = (s ?? '').split('-').map(Number)
  return y && m && w ? { y, m, w } : null
}

/**
 * Skill report sheets the team keeps (Internal, Outsource, …), from Data Sources of any year:
 * a new year needs the same ones before anything is written for it.
 */
async function skillGroups(env: Env): Promise<string[]> {
  // Daily Skill reports (2027 layout) cover every team in one sheet and are not counted here.
  const { results } = await env.DB.prepare(
    "SELECT DISTINCT s.team FROM data_sources s LEFT JOIN source_data d ON d.source_id = s.id WHERE s.enabled = 1 AND s.kind = 'skill_report' AND COALESCE(json_extract(d.rows_json, '$.layout'), 'weekly') != 'daily'",
  ).all<{ team: string }>()
  // A sheet for "All teams" (e.g. a Daily Skill report not synced yet) does not make the Internal /
  // Outsource sheets of other years count as missing.
  const teams = results.map((r) => r.team)
  const split = teams.filter((t) => t !== 'all')
  return split.length ? split : teams
}

/** Is every Google Sheet needed to write this year connected (enabled, right year) in Data Sources? */
async function sheetsConnected(env: Env, _cfg: IcxConfig, kind: IcxJobKind, year: number): Promise<boolean> {
  const targets = await targetsFor(env, kind, year)
  if (kind === 'daily') return targets.length > 0
  if (targets.length && (await yearLayout(env, year)) === 'daily') return true
  const have = new Set(targets.map((t) => t.team))
  return targets.length > 0 && (have.has('all') || (await skillGroups(env)).every((g) => have.has(g)))
}

/**
 * The automatic run, once a day at the hour set by an Owner (Taipei time):
 *  - Daily chat report: the day before (2nd → the 1st's numbers, 3rd → the 2nd's, …)
 *  - Skill report: only when a week has just finished — the 8th writes Week 1 (1-7), the 15th
 *    Week 2, the 22nd Week 3 and the 1st of the next month Week 4 (22-end).
 * Days and weeks whose year has no Google Sheet connected yet are not written: they wait, the
 * dashboard says which sheet is missing, and the next run after it is connected fills them in
 * (up to 31 days and 8 weeks back). A missed run (cron Worker down) catches up the same way.
 */
export async function startAutoRunIfDue(env: Env, at = new Date()): Promise<string[]> {
  const cfg = await loadConfig(env)
  const rt = await loadRuntime(env)
  const now = taipeiNow(at)
  const today = ymd(now.y, now.m, now.d)
  if (now.h < cfg.autoHour || rt.lastAutoDate === today) return []
  // A report that is switched off is not caught up later: switching it on starts with the latest
  // day (yesterday) and the latest finished week, not with the whole time it was off.
  const y2 = addDays(now, -2)
  const off: Partial<Runtime> = {}
  if (!cfg.autoEnabled || !cfg.autoDaily) Object.assign(off, { lastAutoDaily: ymd(y2.y, y2.m, y2.d), waitingDaily: null })
  if (!cfg.autoEnabled || !cfg.autoSkill) Object.assign(off, { lastAutoWeek: weekKey(prevWeek(lastFinishedWeek(now))), waitingWeek: null, lastAutoSkillDay: ymd(y2.y, y2.m, y2.d), openWeeks: [] })
  if (!cfg.autoEnabled) {
    await saveRuntime(env, off) // lastAutoDate is not set, so switching on later today still runs today
    return []
  }
  if (!(await env.DB.prepare("SELECT value FROM settings WHERE key = 'icx_login'").first())) return []
  const patch: Partial<Runtime> = { ...off, lastAutoDate: today }
  const started: string[] = []

  if (cfg.autoDaily && !missingForJob(cfg, 'daily').length) {
    const yesterday = addDays(now, -1)
    const candidates: string[] = []
    for (let i = MAX_CATCH_UP_DAYS - 1; i >= 0; i--) {
      const t = addDays(yesterday, -i)
      const d = ymd(t.y, t.m, t.d)
      if (rt.lastAutoDaily ? d <= rt.lastAutoDaily : i > 0) continue // first automatic run: just yesterday
      candidates.push(d)
    }
    const dates: string[] = []
    let waiting: string | null = null
    const ok = new Map<number, boolean>()
    for (const d of candidates) {
      const y = +d.slice(0, 4)
      if (!ok.has(y)) ok.set(y, await sheetsConnected(env, cfg, 'daily', y))
      if (!ok.get(y)) {
        waiting = d // this day and the ones after it wait for the sheet
        break
      }
      dates.push(d)
    }
    if (dates.length) {
      const label = dates.length === 1 ? `${MONTH_ABBR[+dates[0].slice(5, 7) - 1]} ${+dates[0].slice(8)}, ${dates[0].slice(0, 4)}` : `${dates[0]} to ${dates.at(-1)} (catching up)`
      started.push((await createJob(env, { kind: 'daily', trigger: 'auto', dryRun: false, label, dates, createdBy: null })).id)
      patch.lastAutoDaily = dates.at(-1)!
    }
    patch.waitingDaily = waiting
  }

  if (cfg.autoSkill && !missingForJob(cfg, 'skill').length) {
    const latest = lastFinishedWeek(now)
    const last = parseWeekKey(rt.lastAutoWeek)
    const weeks: { y: number; m: number; w: number }[] = []
    let k = last ? nextWeek(last) : latest
    for (let n = 0; n < 60 && weekKey(k) !== weekKey(nextWeek(latest)); n++, k = nextWeek(k)) weeks.push(k)
    const todo = weeks.slice(-MAX_CATCH_UP_WEEKS)
    const ready: typeof todo = []
    let waiting: string | null = null
    for (const wk of todo) {
      if (!(await sheetsConnected(env, cfg, 'skill', wk.y))) {
        waiting = weekKey(wk)
        break
      }
      ready.push(wk)
    }
    // 2026 sheets keep the weekly write; a year with the Daily Skill report (2027) gets daily rows + weekly checks.
    const layouts = new Map<number, 'daily' | 'weekly' | null>()
    const layoutOf = async (y: number) => {
      if (!layouts.has(y)) layouts.set(y, await yearLayout(env, y))
      return layouts.get(y)
    }
    const weekly: typeof ready = []
    const checks: typeof ready = []
    for (const wk of ready) ((await layoutOf(wk.y)) === 'daily' ? checks : weekly).push(wk)
    if (weekly.length) {
      const r = weekRanges(weekly[0].y, weekly[0].m)[weekly[0].w - 1]
      const label = weekly.length === 1 ? `${MONTH_ABBR[weekly[0].m - 1]} Week ${weekly[0].w} (${r.start}-${r.end}), ${weekly[0].y}` : `${weekly.length} weeks (catching up)`
      started.push((await createJob(env, { kind: 'skill', trigger: 'auto', dryRun: false, label, weeks: weekly.map((w) => ({ ...w, force: true })), skillTarget: 'both', createdBy: null })).id)
    }
    if (ready.length) patch.lastAutoWeek = weekKey(ready.at(-1)!)
    patch.waitingWeek = waiting

    // Daily Skill report: yesterday (and any day missed since the last run, up to 31), plus the weekly checks.
    const yesterday = addDays(now, -1)
    const days: string[] = []
    for (let i = MAX_CATCH_UP_DAYS - 1; i >= 0; i--) {
      const t = addDays(yesterday, -i)
      const d = ymd(t.y, t.m, t.d)
      if (rt.lastAutoSkillDay ? d <= rt.lastAutoSkillDay : i > 0) continue
      const lay = await layoutOf(t.y)
      if (lay === 'weekly') continue // that year's sheet is the weekly layout (written by week above)
      if (lay === null) {
        // no Skill report connected for this year yet: this day and the ones after wait for it
        if (!days.length)
          patch.lastAutoSkillDay =
            rt.lastAutoSkillDay ??
            (() => {
              const p = addDays(t, -1)
              return ymd(p.y, p.m, p.d)
            })()
        break
      }
      days.push(d)
    }
    const open = (rt.openWeeks ?? []).map(parseWeekKey).filter((k): k is { y: number; m: number; w: number } => !!k)
    const allChecks = [...open, ...checks].filter((k, i, a) => a.findIndex((x) => weekKey(x) === weekKey(k)) === i)
    const units: AnyUnit[] = allChecks.flatMap((k) => weekCheckUnits(k.y, k.m, k.w))
    const checked = new Set(units.map((u) => (u as DayRowsUnit).date).filter(Boolean))
    const plain = days.filter((d) => !checked.has(d))
    units.unshift(...dayUnits(plain))
    if (units.length) {
      const one = plain.length === 1 && !allChecks.length
      const t = parseYmd(plain[0] ?? '')
      const wkLabel = allChecks.map((k) => `${MONTH_ABBR[k.m - 1]} Week ${k.w} check`).join(', ')
      const label =
        one && t
          ? `${MONTH_ABBR[t.m - 1]} ${t.d}, ${t.y}`
          : [plain.length ? (plain.length === 1 && t ? `${MONTH_ABBR[t.m - 1]} ${t.d}` : `${plain.length} days`) : '', wkLabel].filter(Boolean).join(' + ')
      started.push((await createJob(env, { kind: 'skill', trigger: 'auto', dryRun: false, label, units, createdBy: null })).id)
      patch.openWeeks = (rt.openWeeks ?? []).filter((k) => !allChecks.some((x) => weekKey(x) === k))
    }
    if (days.length) patch.lastAutoSkillDay = days.at(-1)!
  }
  await saveRuntime(env, patch)
  return started
}

/** Which Google Sheets ICX Automation needs but cannot find — shown at the top of the dashboard. */
export async function sheetCoverage(env: Env, at = new Date()): Promise<SheetCoverage> {
  const cfg = await loadConfig(env)
  const rt = await loadRuntime(env)
  const out: SheetCoverage = { items: [], waitingDaily: rt.waitingDaily ?? null, waitingWeek: rt.waitingWeek ?? null }
  const daily = !missingForJob(cfg, 'daily').length
  const skill = !missingForJob(cfg, 'skill').length
  if (!daily && !skill) return out // ICX Automation not set up: nothing to warn about
  const now = taipeiNow(at)
  const needed = new Set([addDays(now, -1).y, lastFinishedWeek(now).y, now.y])
  const years: { year: number; level: 'missing' | 'upcoming' }[] = [...needed].sort().map((year) => ({ year, level: 'missing' as const }))
  if (now.m === 12 && now.d >= 15) years.push({ year: now.y + 1, level: 'upcoming' })
  for (const { year, level } of years) {
    if (daily && !(await targetsFor(env, 'daily', year)).length) out.items.push({ year, level, kind: 'chat_report', team: 'all' })
    if (skill) {
      const have = new Set((await targetsFor(env, 'skill', year)).map((t) => t.team))
      if (!have.has('all')) for (const g of await skillGroups(env)) if (!have.has(g)) out.items.push({ year, level, kind: 'skill_report', team: g as 'internal' | 'outsource' })
    }
  }
  return out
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
    u.text = `${t.y} Google Sheet not connected — add the ${t.y} Daily chat report (Weekly & monthly chat report) in Data Sources. Nothing was written.`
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

const SHEET_LABEL: Record<string, string> = { internal: 'Internal', outsource: 'Outsource', all: 'All teams' }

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
      u.text = `${u.y} Google Sheet not connected — add the ${u.y} Skill report(s) in Data Sources. Nothing was written.`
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
    // Every ICX team is read on its own (one request per team keeps each under ICX's 30 s limit);
    // then each sheet fills the agents of its own list, matched by name, whichever team they are in.
    u.groups = cfg.teams.map((t) => t.id)
    const have = new Set(targets.map((t) => t.team))
    u.missing = (st.skillTarget ?? 'both') === 'both' && !have.has('all') ? (await skillGroups(env)).filter((g) => !have.has(g)) : []
    u.gi = 0
    u.agentsBy = {}
    u.phase = 'whole'
  }

  const span = u.span!
  const allDays = () => Array.from({ length: span.end - span.start + 1 }, (_, i) => span.start + i)
  const group = u.groups[u.gi ?? 0]
  const teamName = (id: string) => cfg.teams.find((t) => t.id === id)?.name ?? 'Team'
  const gcfg: IcxConfig = { ...cfg, teams: cfg.teams.filter((t) => t.id === group) }
  const prefix = u.groups.length > 1 ? `${teamName(group)} team: ` : ''
  let calledIcx = false

  if (u.phase === 'whole') {
    // Always ask ICX for the whole week first: its own weekly FRT / MRT / AHT are exact, while
    // averaging single days is only an approximation (worst for agents with few chats).
    // A timeout is retried as a whole week (up to WHOLE_TRIES); only then are days used.
    if (span.start === span.end) {
      u.phase = 'days'
      u.pendingDays = allDays()
      u.tries = {}
      u.notes = { 0: '' }
    } else {
      calledIcx = true
      if ((u.wholeTries ?? 0) > 0) await sleep(5000)
      const load = async (force: boolean) => slim(await fetchLeaderboard(gcfg, await getToken(env, cfg, force), ymd(u.y, u.m, span.start), ymd(u.y, u.m, span.end)))
      try {
        try {
          u.agents = await load(false)
        } catch (e) {
          if (!(e instanceof IcxError && e.kind === 'auth')) throw e
          u.agents = await load(true) // token refreshed; a timeout here is handled below like any other
        }
        u.phase = 'write'
      } catch (e) {
        if (e instanceof IcxError && e.kind === 'timeout') {
          u.wholeTries = (u.wholeTries ?? 0) + 1
          u.state = 'running'
          if (u.wholeTries < WHOLE_TRIES) {
            u.text = `${prefix}whole week timed out (${u.wholeTries}/${WHOLE_TRIES}) — trying the whole week again`
            return
          }
          u.phase = 'days'
          u.pendingDays = allDays()
          u.tries = {}
          u.notes = { 0: `whole week timed out ${WHOLE_TRIES}× → day by day` }
          u.approx = [...(u.approx ?? []), group]
          u.text = `${prefix}${u.notes[0]} · 0/${u.pendingDays.length} days`
          return
        } else throw e
      }
    }
  }

  if (u.phase === 'days' && !calledIcx) {
    const batch = u.pendingDays.slice(0, DAYS_IN_PARALLEL)
    const wait = Math.max(...batch.map((d) => DAY_WAITS[u.tries[d] ?? 0] ?? 30000))
    if (wait) await sleep(wait)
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
      } else if (r.reason instanceof IcxError && (r.reason.kind === 'timeout' || r.reason.kind === 'busy')) {
        u.tries[d] = (u.tries[d] ?? 0) + 1
        if (u.tries[d] >= DAY_TRIES) {
          // ICX is overloaded right now: pause this week and try again later instead of failing.
          u.rounds = (u.rounds ?? 0) + 1
          if (u.rounds >= PAUSE_ROUNDS) {
            u.state = 'failed'
            u.text = `${prefix}Day ${d}: ICX kept timing out (over 30 s, ${PAUSE_ROUNDS} rounds) — Retry later`
            return
          }
          u.tries = {}
          u.retryAt = new Date(Date.now() + PAUSE_MS).toISOString()
          u.state = 'waiting'
          u.text = `${prefix}ICX is busy (Day ${d} timed out ${DAY_TRIES}×) — trying again at ${new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(Date.parse(u.retryAt)))} (round ${u.rounds + 1} of ${PAUSE_ROUNDS})`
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
      u.wholeTries = 0
      u.state = 'running'
      u.text = `${teamName(group)} team loaded · loading ${teamName(u.groups[u.gi])} team…`
      return
    }

    const targets = await targetsFor(env, 'skill', u.y, st.skillTarget)
    const parts: string[] = []
    let warn = false
    const all = u.groups.flatMap((g) => u.agentsBy![g] ?? [])
    const map = buildApiMap(all)
    // The same name in two ICX teams would add their numbers together: say so.
    const seen = new Map<string, string>()
    const twice = new Set<string>()
    for (const g of u.groups)
      for (const k of new Set((u.agentsBy![g] ?? []).map((a) => norm(a.agent_name)))) {
        if (seen.has(k) && seen.get(k) !== g) twice.add(map.byName.get(k)?.name ?? k)
        seen.set(k, g)
      }
    const used = new Set<string>()
    for (const src of targets) {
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
    if (twice.size) {
      parts.push(`⚠️ in two ICX teams (numbers added together): ${shortList([...twice])}`)
      warn = true
    }
    const unused = [...map.byName.entries()].filter(([k, s]) => !used.has(k) && s.total > 0).map(([, s]) => s.name)
    if (unused.length) {
      parts.push(`⚠️ in ICX but not in any sheet: ${shortList(unused)}`)
      warn = true
    }
    if (!map.csatKey && all.length) {
      parts.push('⚠️ CSAT not found')
      warn = true
    }
    if (u.approx?.length) {
      parts.push(
        `⚠️ ${u.approx.map((g) => teamName(g)).join(' / ')} team: ICX was too slow for the whole week, so FRT / MRT / AHT are averages of single days — run this week again later for ICX’s exact weekly figures`,
      )
      warn = true
    }
    if (u.missing?.length) {
      parts.push(`⚠️ ${u.missing.map((g) => SHEET_LABEL[g] ?? g).join(' / ')} ${u.y} Skill report not connected — not written`)
      warn = true
    }
    u.agentsBy = {} // no longer needed; keeps the stored run small
    u.state = warn ? 'warn' : 'ok'
    u.text = parts.join(' | ') || 'no sheet rows'
  }
}

// ─────────────────────────── Daily Skill report (2027 layout) ───────────────────────────

/** Is this Skill report the 2027 Daily Skill layout (a block per day with "Date | PSD-ID | …")? */
export async function isDailyLayout(env: Env, spreadsheetId: string, m = 1): Promise<boolean> {
  const meta = await getSheetTabs(env.GOOGLE_SA_KEY, spreadsheetId)
  const tab = findSkillMonthTab(
    meta.tabs.map((x) => x.title),
    m,
  )
  if (!tab) return false
  const [v] = await batchGetValues(env.GOOGLE_SA_KEY, spreadsheetId, [`${quote(tab)}!A30:B120`])
  return (
    ((v?.values ?? []) as unknown[][]).filter(
      (r) =>
        String(r[0] ?? '')
          .trim()
          .toLowerCase() === 'date' &&
        String(r[1] ?? '')
          .trim()
          .toLowerCase()
          .startsWith('psd'),
    ).length >= 2
  )
}

/** Layout of a year's Skill report(s): from the last sync when there is one, else read from the sheet. */
export async function yearLayout(env: Env, year: number): Promise<'daily' | 'weekly' | null> {
  const targets = await targetsFor(env, 'skill', year)
  if (!targets.length) return null
  for (const t of targets) {
    const r = await env.DB.prepare("SELECT json_extract(rows_json, '$.layout') AS layout FROM source_data WHERE source_id = ?").bind(t.id).first<{ layout: string | null }>()
    if (r?.layout === 'daily') return 'daily'
    if (r?.layout === 'weekly') continue
    try {
      if (await isDailyLayout(env, t.spreadsheet_id)) return 'daily'
    } catch {
      /* unreadable now: treated as the weekly layout */
    }
  }
  return 'weekly'
}

async function dailyTargets(env: Env, year: number): Promise<TargetSource[]> {
  const out: TargetSource[] = []
  for (const t of await targetsFor(env, 'skill', year)) {
    const r = await env.DB.prepare("SELECT json_extract(rows_json, '$.layout') AS layout FROM source_data WHERE source_id = ?").bind(t.id).first<{ layout: string | null }>()
    if (r?.layout === 'daily' || (r?.layout !== 'weekly' && (await isDailyLayout(env, t.spreadsheet_id).catch(() => false)))) out.push(t)
  }
  return out
}

const FIELDS5 = ['Total Chat', 'FRT', 'MRT', 'AHT', 'CSAT'] as const
const MAX_CHANGES = 400
const cellNum = (v: unknown): number | null => {
  if (v === '' || v === null || v === undefined) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const same = (a: number | null, b: number | null, f: string) => (a === null || b === null ? a === b : f === 'CSAT' ? Math.abs(a - b) < 0.00005 : Math.abs(a - b) < 0.5)
const show = (v: number | null, f: string) => (v === null ? null : f === 'CSAT' ? `${(v * 100).toFixed(2)}%` : f === 'Total Chat' ? v : secToText(v))

async function loadDayFromIcx(env: Env, cfg: IcxConfig, group: string, start: string, end: string): Promise<LeaderboardAgent[]> {
  const gcfg: IcxConfig = { ...cfg, teams: cfg.teams.filter((t) => t.id === group) }
  const load = async (force: boolean) => slim(await fetchLeaderboard(gcfg, await getToken(env, cfg, force), start, end))
  try {
    return await load(false)
  } catch (e) {
    if (!(e instanceof IcxError && e.kind === 'auth')) throw e
    return load(true)
  }
}

async function runDayRowsUnit(env: Env, cfg: IcxConfig, st: JobState, u: DayRowsUnit, dryRun: boolean): Promise<void> {
  const t = parseYmd(u.date)!
  if (!u.groups) {
    if (!(await dailyTargets(env, t.y)).length) {
      u.state = 'failed'
      u.text = `${t.y} Daily Skill report not connected — add it in Data Sources. Nothing was written.`
      return
    }
    u.groups = cfg.teams.map((x) => x.id)
    u.gi = 0
    u.agentsBy = {}
    u.tries = 0
  }
  const teamName = (id: string) => cfg.teams.find((x) => x.id === id)?.name ?? 'Team'

  // 1. Read the day from ICX, one team per step (each team is one request, well under ICX's 30 s).
  if ((u.gi ?? 0) < u.groups.length) {
    const group = u.groups[u.gi ?? 0]
    if (u.tries) await sleep(DAY_WAITS[u.tries] ?? 30000)
    try {
      u.agentsBy![group] = await loadDayFromIcx(env, cfg, group, u.date, u.date)
      u.gi = (u.gi ?? 0) + 1
      u.tries = 0
    } catch (e) {
      if (!(e instanceof IcxError && (e.kind === 'timeout' || e.kind === 'busy'))) throw e
      u.tries = (u.tries ?? 0) + 1
      if (u.tries < DAY_TRIES) {
        u.state = 'running'
        u.text = `${teamName(group)} team: ICX slow (try ${u.tries}/${DAY_TRIES}) — trying again`
        return
      }
      u.rounds = (u.rounds ?? 0) + 1
      if (u.rounds >= PAUSE_ROUNDS) {
        u.state = 'failed'
        u.text = `ICX kept timing out (over 30 s, ${PAUSE_ROUNDS} rounds) — nothing written for this day${u.check ? '; the week stays open' : ''}`
        return
      }
      u.tries = 0
      u.retryAt = new Date(Date.now() + PAUSE_MS).toISOString()
      u.state = 'waiting'
      u.text = `ICX is busy — trying again at ${new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(Date.parse(u.retryAt)))} (round ${u.rounds + 1} of ${PAUSE_ROUNDS})`
      return
    }
    if (u.gi < u.groups.length) {
      u.state = 'running'
      u.text = `${teamName(group)} team read · reading ${teamName(u.groups[u.gi])} team…`
      return
    }
  }

  // 2. Match ICX agents to the Total Summary by name; one person in two ICX teams is added together.
  const icx = u.groups.flatMap((g) => (u.agentsBy![g] ?? []).map((a) => ({ a, g })))
  u.icxTotal = icx.reduce((n, x) => n + (Number(x.a[FIELD_TOTAL_CHAT]) || 0), 0)
  const parts: string[] = []
  let warn = false
  let written = 0
  let changed = 0
  let filled = 0
  for (const src of await dailyTargets(env, t.y)) {
    const meta = await getSheetTabs(env.GOOGLE_SA_KEY, src.spreadsheet_id)
    const tab = findSkillMonthTab(
      meta.tabs.map((x) => x.title),
      t.m,
    )
    if (!tab) throw new IcxError(`Month tab "${MONTH_ABBR[t.m - 1]}" not found in ${src.name}.`, 'sheet')
    const [list, colsAD] = await batchGetValues(env.GOOGLE_SA_KEY, src.spreadsheet_id, [`${quote(tab)}!A4:D34`, `${quote(tab)}!A1:E1300`])
    const agents: SheetAgent[] = ((list?.values ?? []) as unknown[][])
      .map((r) => ({ id: String(r[0] ?? '').trim(), staff: String(r[1] ?? '').trim(), cs: String(r[2] ?? '').trim(), team: String(r[3] ?? '').trim() }))
      .filter((a) => a.id && a.cs)
    const ad = (colsAD?.values ?? []) as unknown[][]
    const block = dayBlocks(
      ad.map((r) => r[0]),
      ad.map((r) => r[3]),
    ).find((b) => b.day === t.d)
    if (!block) throw new IcxError(`Day ${t.d} block not found in tab ${tab} of ${src.name}.`, 'sheet')
    const label = String(ad[block.first - 1]?.[0] ?? '')
    if (label && !new RegExp(`\\b${t.d}\\s*$`).test(label)) throw new IcxError(`Tab ${tab} of ${src.name}: the Day ${t.d} block starts with "${label}". Check the day blocks.`, 'sheet')
    const [vals] = await batchGetValues(env.GOOGLE_SA_KEY, src.spreadsheet_id, [`${quote(tab)}!D${block.first}:J${block.last}`])
    const cur = (vals?.values ?? []) as unknown[][]

    // ICX entries per Total Summary agent
    const per = new Map<number, LeaderboardAgent[]>()
    const teamsOf = new Map<number, Set<string>>()
    const unmatched: string[] = []
    const ambiguous: string[] = []
    for (const { a, g } of icx) {
      const name = String(a.agent_name ?? '').trim()
      const chats = Number(a[FIELD_TOTAL_CHAT]) || 0
      const i = matchIcxToSheet(name, agents, cfg.aliases)
      if (i < 0) {
        if (chats > 0) (i === -2 ? ambiguous : unmatched).push(name)
        continue
      }
      per.set(i, [...(per.get(i) ?? []), { ...a, agent_name: `#${i}` }])
      teamsOf.set(i, (teamsOf.get(i) ?? new Set()).add(g))
    }

    // Rows: an agent keeps the row with their Cs Name; a new one takes the first empty row.
    const rowOf = new Map<string, number>()
    cur.forEach((r, k) => {
      const n = norm(r[0])
      if (n && !rowOf.has(n)) rowOf.set(n, k)
    })
    const free = Array.from({ length: block.last - block.first + 1 }, (_, k) => k).filter((k) => !norm(cur[k]?.[0]))
    const wasEmpty = cur.every((r) => cellNum(r?.[2]) === null)
    const out = new Map<number, unknown[]>()
    const merged: string[] = []
    agents.forEach((ag, i) => {
      const entries = per.get(i)
      const stats = entries ? buildApiMap(entries).byName.get(norm(`#${i}`)) : undefined
      const map = entries ? buildApiMap(entries) : null
      const has = !!stats && stats.total > 0
      let k = rowOf.get(norm(ag.cs))
      if (k === undefined && !has) return
      if (k === undefined) {
        k = free.shift()
        if (k === undefined) throw new IcxError(`Day ${t.d} block in ${tab} is full (${block.last - block.first + 1} rows). Add rows to the day blocks.`, 'sheet')
      }
      if ((teamsOf.get(i)?.size ?? 0) > 1) merged.push(ag.cs)
      const old = [0, 1, 2, 3, 4].map((x) => cellNum(cur[k!]?.[2 + x]))
      const next: (number | null)[] = has
        ? [
            stats!.total,
            stats!.frt > 0 ? Math.round(stats!.frt) : null,
            stats!.mrt > 0 ? Math.round(stats!.mrt) : null,
            stats!.aht > 0 ? Math.round(stats!.aht) : null,
            map!.csatKey && stats!.csat > 0 ? +csatValue(stats!.csat, cfg.csatDisplay).toFixed(4) : null,
          ]
        : [null, null, null, null, null]
      const diff = FIELDS5.filter((f, x) => !same(old[x], next[x], f))
      const nameCell = String(cur[k]?.[0] ?? '')
      if (!diff.length && norm(nameCell) === norm(ag.cs) && (has ? String(cur[k]?.[1] ?? '') === ag.team : true)) {
        if (has) written++
        return
      }
      if (has) written++
      out.set(k, [ag.cs, ag.team, ...next.map((v) => (v === null ? '' : v))])
      if (wasEmpty) {
        if (has) filled++
        return
      }
      for (const f of diff) {
        const x = FIELDS5.indexOf(f)
        changed++
        st.changeCount = (st.changeCount ?? 0) + 1
        if ((st.changes ??= []).length < MAX_CHANGES)
          st.changes.push({
            date: u.date,
            id: normId(ag.id),
            name: ag.cs,
            field: f,
            old: show(old[x], f),
            next: show(next[x], f),
            kind: old[x] === null ? 'filled' : next[x] === null ? 'cleared' : 'changed',
          })
      }
    })
    if (wasEmpty && filled) {
      st.changeCount = (st.changeCount ?? 0) + (u.check ? 1 : 0) // one line: "N agents written"
      if (u.check && (st.changes ??= []).length < MAX_CHANGES) st.changes.push({ date: u.date, id: '', name: `${filled} agents`, field: 'All', old: null, next: 'written', kind: 'filled' })
    }

    if (dryRun) {
      for (const [k, v] of [...out].sort((a, b) => a[0] - b[0])) {
        if (st.preview!.rows.length >= PREVIEW_LIMIT) break
        st.preview!.rows.push({
          sheet: src.name,
          where: u.date,
          name: String(v[0]),
          current: [0, 1, 2, 3, 4].map((x) => (cur[k]?.[2 + x] ?? null) as string | number | null),
          next: v.slice(2) as (string | number | null)[],
        })
      }
    } else if (out.size) {
      // Only Cs Name, Team and Total Chat … CSAT (D–J) of the rows that change; B / C are the sheet's formulas.
      const rows = [...out.keys()].sort((a, b) => a - b)
      const data: { range: string; values: SheetCell[][] }[] = []
      for (let i = 0; i < rows.length;) {
        let j = i
        while (j + 1 < rows.length && rows[j + 1] === rows[j] + 1) j++
        data.push({ range: `${quote(tab)}!D${block.first + rows[i]}:J${block.first + rows[j]}`, values: rows.slice(i, j + 1).map((k) => out.get(k) as SheetCell[]) })
        i = j + 1
      }
      await batchUpdateValues(env.GOOGLE_SA_KEY, src.spreadsheet_id, data)
      if (!st.written.includes(src.id)) st.written.push(src.id)
    }
    const p = [wasEmpty ? `${written} agents written` : !out.size ? `${written} agents · same as sheet` : `${written} agents · ${changed} cell${changed === 1 ? '' : 's'} corrected`]
    if (dryRun) p[0] = `${written} agents matched · ${out.size} row${out.size === 1 ? '' : 's'} would change`
    if (merged.length) p.push(`added together from two ICX teams: ${shortList(merged)}`)
    if (unmatched.length) {
      p.push(`⚠️ in ICX but not in the Total Summary: ${shortList(unmatched)}`)
      warn = true
    }
    if (ambiguous.length) {
      p.push(`⚠️ name fits two agents (add an alias): ${shortList(ambiguous)}`)
      warn = true
    }
    if (!written && u.icxTotal === 0) {
      p.push('⚠️ ICX has no chats for this day yet')
      warn = true
    }
    parts.push(p.join(' · '))
  }
  u.agentsBy = {} // keeps the stored run small
  u.state = warn ? 'warn' : 'ok'
  u.text = parts.join(' | ')
}

async function runWeekDoneUnit(env: Env, cfg: IcxConfig, st: JobState, u: WeekDoneUnit, trigger: 'auto' | 'manual'): Promise<void> {
  const days = st.units.filter((x): x is DayRowsUnit => (x as DayRowsUnit).mode === 'day' && (x as DayRowsUnit).week === u.week)
  const bad = days.filter((d) => d.state !== 'ok' && d.state !== 'warn')
  if (bad.length) {
    u.state = 'failed'
    u.text = `Not complete: ${bad.map((d) => d.label.replace(' · check', '')).join(', ')} could not be checked — the week is checked again ${trigger === 'auto' ? 'at the next automatic run' : 'when you run it again'}`
    if (trigger === 'auto') await saveRuntime(env, { openWeeks: [...new Set([...((await loadRuntime(env)).openWeeks ?? []), u.week])] })
    return
  }
  const r = weekRanges(u.y, u.m)[u.w - 1]
  const groups = cfg.teams.map((x) => x.id)
  // ICX's own whole-week total of chats, compared with the days added up (one try per team; a slow ICX skips this check).
  if (!u.skippedWhole && (u.gi ?? 0) < groups.length) {
    try {
      const a = await loadDayFromIcx(env, cfg, groups[u.gi ?? 0], ymd(u.y, u.m, r.start), ymd(u.y, u.m, r.end))
      u.wholeTotal = (u.wholeTotal ?? 0) + a.reduce((n, x) => n + (Number(x[FIELD_TOTAL_CHAT]) || 0), 0)
      u.gi = (u.gi ?? 0) + 1
    } catch (e) {
      if (!(e instanceof IcxError && (e.kind === 'timeout' || e.kind === 'busy'))) throw e
      u.skippedWhole = true
    }
    if (!u.skippedWhole && (u.gi ?? 0) < groups.length) {
      u.state = 'running'
      u.text = 'checking ICX whole-week total…'
      return
    }
  }
  const sum = days.reduce((n, d) => n + (d.icxTotal ?? 0), 0)
  const fixes = st.changes?.filter((c) => days.some((d) => d.date === c.date)).length ?? 0
  const p = [`${days.length} / ${days.length} days checked`, fixes ? `${fixes} change${fixes === 1 ? '' : 's'}` : 'no changes']
  let warn = days.some((d) => d.state === 'warn')
  if (u.skippedWhole) p.push('whole-week total not compared (ICX slow)')
  else if (u.wholeTotal === sum) p.push(`whole week ${sum.toLocaleString('en-US')} = days ${sum.toLocaleString('en-US')} chats`)
  else {
    p.push(`⚠️ ICX whole week ${u.wholeTotal?.toLocaleString('en-US')} ≠ days added up ${sum.toLocaleString('en-US')} chats`)
    warn = true
  }
  u.state = warn ? 'warn' : 'ok'
  u.text = p.join(' · ')
  if (trigger === 'auto') {
    const rt = await loadRuntime(env)
    if (rt.openWeeks?.includes(u.week)) await saveRuntime(env, { openWeeks: rt.openWeeks.filter((k) => k !== u.week) })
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

  const pending = st.units.filter((u) => u.state === 'waiting' || u.state === 'running')
  // A week is completed only after all its days: its "complete" step waits for them.
  const daysLeft = (wk: string) => pending.some((x) => (x as DayRowsUnit).mode === 'day' && (x as DayRowsUnit).week === wk)
  const unit = pending.find(
    (u) => (!(u as SkillUnit).retryAt || Date.parse((u as SkillUnit).retryAt!) <= Date.now()) && !((u as WeekDoneUnit).mode === 'weekdone' && daysLeft((u as WeekDoneUnit).week)),
  )
  if (!unit && pending.length) {
    // Every unit left is paused until ICX has had a rest; nothing to do on this call.
    await env.DB.prepare('UPDATE icx_jobs SET lease_until = NULL WHERE id = ?').bind(id).run()
    return getJob(env, id, true)
  }
  if (unit) {
    delete (unit as SkillUnit).retryAt
    unit.state = 'running'
    try {
      const missing = missingForJob(cfg, row.kind)
      if (missing.length) throw new IcxError(`Fill in ${missing.join(', ')} in ICX Automation first.`, 'config')
      if (row.kind === 'daily') await runDailyUnit(env, cfg, st, unit as DailyUnit, dryRun)
      else if ((unit as DayRowsUnit).mode === 'day') await runDayRowsUnit(env, cfg, st, unit as DayRowsUnit, dryRun)
      else if ((unit as WeekDoneUnit).mode === 'weekdone') await runWeekDoneUnit(env, cfg, st, unit as WeekDoneUnit, row.trigger)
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
    const what = row.kind === 'daily' || counted.some((u) => (u as DayRowsUnit).mode) ? 'step(s)' : 'week(s)'
    if (!message) message = bad + some ? `${bad + some} of ${counted.length} ${row.kind === 'daily' ? 'day(s)' : what} need a retry` : dryRun ? 'Test finished — nothing was written' : 'Finished'
  }

  const t = nowIso()
  await env.DB.prepare('UPDATE icx_jobs SET state_json = ?, status = ?, message = ?, updated_at = ?, finished_at = ?, lease_until = NULL WHERE id = ?')
    .bind(JSON.stringify(st), status, message, t, status === 'running' ? null : t, id)
    .run()
  return getJob(env, id, true)
}

/** Running jobs that have something to do now (not only weeks paused until ICX has had a rest). */
export async function readyJobs(env: Env): Promise<number> {
  const { results } = await env.DB.prepare("SELECT state_json FROM icx_jobs WHERE status = 'running'").all<{ state_json: string }>()
  const now = Date.now()
  return results.filter((r) => {
    const st = JSON.parse(r.state_json) as JobState
    const pending = st.units.filter((u) => u.state === 'waiting' || u.state === 'running')
    const daysLeft = (wk: string) => pending.some((x) => (x as DayRowsUnit).mode === 'day' && (x as DayRowsUnit).week === wk)
    return (
      !pending.length ||
      pending.some((u) => (!(u as SkillUnit).retryAt || Date.parse((u as SkillUnit).retryAt!) <= now) && !((u as WeekDoneUnit).mode === 'weekdone' && daysLeft((u as WeekDoneUnit).week)))
    )
  }).length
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
