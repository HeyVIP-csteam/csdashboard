/**
 * ICX Automation — shared logic.
 *
 * The dashboard reads report numbers from ICX (the chat platform) and writes
 * them into the existing Google Sheets, exactly like the team's Apps Scripts
 * (BotAgentReport.gs and WeeklyReport.gs) did. The Sheets stay the record;
 * the dashboard then reads them as before.
 *
 * Everything here is pure (no network) so it can be tested on its own.
 * Workspace, bot and team IDs and name aliases are entered by an Owner in the
 * ICX Automation page and stored in D1 — nothing about them is in the code.
 */

export type CsatDisplay = 'as_sheet' | 'out_of_5' | 'score'

export interface IcxBrand {
  /** Label used in results, e.g. "CX" */
  name: string
  /** ICX bot ID of the brand */
  botId: string
  /** Sheet column for agent-handled chats, e.g. "B" */
  agentCol: string
  /** Sheet column for bot-only chats, e.g. "I" */
  botCol: string
}

export interface IcxTeam {
  name: string
  id: string
  /** Which Skill report this team's agents are written to */
  sheet: 'internal' | 'outsource'
}

export interface IcxAlias {
  /** Name as written in column B of the Skill report */
  sheetName: string
  /** agent_name in ICX */
  icxName: string
}

export interface IcxConfig {
  baseUrl: string
  workspaceId: string
  brands: IcxBrand[]
  teams: IcxTeam[]
  aliases: IcxAlias[]
  csatDisplay: CsatDisplay
  /** Automatic run on or off (master switch) */
  autoEnabled: boolean
  /** Per report: include it in the automatic run */
  autoDaily: boolean
  autoSkill: boolean
  /** Hour of the automatic run, Taipei time (0–23). It reads YESTERDAY for the Daily chat report. */
  autoHour: number
}

export const DEFAULT_ICX_CONFIG: IcxConfig = {
  baseUrl: '',
  workspaceId: '',
  brands: [],
  teams: [],
  aliases: [],
  csatDisplay: 'as_sheet',
  autoEnabled: false,
  autoDaily: true,
  autoSkill: true,
  autoHour: 4,
}

export const CSAT_DISPLAY_LABELS: Record<CsatDisplay, string> = {
  as_sheet: '3.7 → 3.70% (same as the current sheets)',
  out_of_5: '3.7 → 74.00% (score ÷ 5)',
  score: '3.7 → 3.70 (plain number)',
}

export type IcxConfigErrors = Partial<Record<'baseUrl' | 'workspaceId' | 'brands' | 'teams' | 'aliases' | 'csatDisplay' | 'autoHour', string>>

const ID_RE = /^[0-9a-fA-F-]{8,64}$/
const COL_RE = /^[A-Z]{1,2}$/

/** ICX's API host. Only https on icxglobal.ai is accepted, so a saved ICX password can never be sent elsewhere. */
export function isAllowedIcxUrl(url: string, allowLocal = false): boolean {
  try {
    const u = new URL(url)
    if (allowLocal && u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return true
    return u.protocol === 'https:' && (u.hostname === 'icxglobal.ai' || u.hostname.endsWith('.icxglobal.ai')) && !u.username && !u.password
  } catch {
    return false
  }
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

export function validateIcxConfig(input: unknown, allowLocal = false): { ok: true; value: IcxConfig } | { ok: false; errors: IcxConfigErrors } {
  const i = (input ?? {}) as Partial<IcxConfig>
  const errors: IcxConfigErrors = {}
  const baseUrl = str(i.baseUrl).replace(/\/+$/, '')
  if (baseUrl && !isAllowedIcxUrl(baseUrl, allowLocal)) errors.baseUrl = 'Use the ICX API address, e.g. https://be-xxx.icxglobal.ai'
  const workspaceId = str(i.workspaceId)
  if (workspaceId && !ID_RE.test(workspaceId)) errors.workspaceId = 'Paste the workspace ID (letters, numbers and dashes)'

  const brands: IcxBrand[] = []
  const brandNames = new Set<string>()
  for (const b of Array.isArray(i.brands) ? i.brands : []) {
    const brand = { name: str(b?.name), botId: str(b?.botId), agentCol: str(b?.agentCol).toUpperCase(), botCol: str(b?.botCol).toUpperCase() }
    if (!brand.name && !brand.botId && !brand.agentCol && !brand.botCol) continue // empty row
    if (!brand.name || brand.name.length > 40) errors.brands = 'Every brand needs a name'
    else if (brandNames.has(brand.name.toLowerCase())) errors.brands = `Brand "${brand.name}" is listed twice`
    else if (!ID_RE.test(brand.botId)) errors.brands = `Check the bot ID of ${brand.name}`
    else if (!COL_RE.test(brand.agentCol) || !COL_RE.test(brand.botCol)) errors.brands = `Use column letters (e.g. B, I) for ${brand.name}`
    else if (colToNum(brand.agentCol) === 1 || colToNum(brand.botCol) === 1 || brand.agentCol === brand.botCol) errors.brands = `Columns of ${brand.name} must differ and not be A (A holds "Day -N")`
    brandNames.add(brand.name.toLowerCase())
    brands.push(brand)
  }
  if (brands.length > 20) errors.brands = 'At most 20 brands'

  const teams: IcxTeam[] = []
  for (const t of Array.isArray(i.teams) ? i.teams : []) {
    const team: IcxTeam = { name: str(t?.name), id: str(t?.id), sheet: t?.sheet === 'outsource' ? 'outsource' : 'internal' }
    if (!team.name && !team.id) continue
    if (!team.name || team.name.length > 40) errors.teams = 'Every team needs a name'
    else if (!ID_RE.test(team.id)) errors.teams = `Check the team ID of ${team.name}`
    teams.push(team)
  }
  if (teams.length > 20) errors.teams = 'At most 20 teams'

  const aliases: IcxAlias[] = []
  for (const a of Array.isArray(i.aliases) ? i.aliases : []) {
    const alias = { sheetName: str(a?.sheetName), icxName: str(a?.icxName) }
    if (!alias.sheetName && !alias.icxName) continue
    if (!alias.sheetName || !alias.icxName || alias.sheetName.length > 80 || alias.icxName.length > 80) errors.aliases = 'Fill both names of every alias'
    aliases.push(alias)
  }
  if (aliases.length > 300) errors.aliases = 'At most 300 aliases'

  const csatDisplay = i.csatDisplay ?? 'as_sheet'
  if (!(csatDisplay in CSAT_DISPLAY_LABELS)) errors.csatDisplay = 'Choose how CSAT is written'
  const autoHour = i.autoHour ?? 4
  if (typeof autoHour !== 'number' || !Number.isInteger(autoHour) || autoHour < 0 || autoHour > 23) errors.autoHour = 'Choose an hour'
  if (Object.keys(errors).length) return { ok: false, errors }
  return { ok: true, value: { baseUrl, workspaceId, brands, teams, aliases, csatDisplay, autoEnabled: !!i.autoEnabled, autoDaily: i.autoDaily !== false, autoSkill: i.autoSkill !== false, autoHour } }
}

export function icxConfigWithDefaults(stored: unknown): IcxConfig {
  const v = validateIcxConfig({ ...DEFAULT_ICX_CONFIG, ...((stored ?? {}) as object) }, true)
  return v.ok ? v.value : DEFAULT_ICX_CONFIG
}

/** What still has to be filled in before a job can run. */
export function missingForJob(cfg: IcxConfig, kind: IcxJobKind): string[] {
  const m: string[] = []
  if (!cfg.baseUrl) m.push('ICX API address')
  if (!cfg.workspaceId) m.push('workspace ID')
  if (kind === 'daily' && !cfg.brands.length) m.push('brands')
  if (kind === 'skill' && !cfg.teams.length) m.push('teams')
  return m
}

// ─────────────────────────── jobs (shared with the UI) ───────────────────────────

export type IcxJobKind = 'daily' | 'skill'
export type IcxJobStatus = 'running' | 'done' | 'partial' | 'failed' | 'cancelled'
export type IcxSkillTarget = 'both' | 'internal' | 'outsource'

export const JOB_LABELS: Record<IcxJobKind, string> = { daily: 'Daily chat report', skill: 'Skill report' }

/** One line of a run: a day (Daily chat report) or a week (Skill report). */
export interface IcxUnitView {
  key: string
  label: string
  state: 'waiting' | 'running' | 'ok' | 'warn' | 'failed' | 'skipped'
  text: string
  /** Daily chat report: brands that failed, so Retry can redo only those */
  failedBrands?: string[]
  /** Paused because ICX was too slow: tried again at this time */
  retryAt?: string
}

/** Daily Skill report (2027 layout): a cell the run filled in or corrected, "old → new". */
export interface IcxChange {
  date: string
  id: string
  name: string
  field: string
  old: string | number | null
  next: string | number | null
  kind: 'filled' | 'changed' | 'cleared'
}

/** Test runs (no write) keep what would be written next to what the sheet has now. */
export interface IcxPreviewRow {
  sheet: string
  where: string
  name: string
  current: (string | number | null)[]
  next: (string | number | null)[]
}

export interface IcxJobView {
  id: string
  kind: IcxJobKind
  trigger: 'auto' | 'manual'
  dryRun: boolean
  status: IcxJobStatus
  label: string
  units: IcxUnitView[]
  message: string | null
  preview?: { columns: string[]; rows: IcxPreviewRow[] }
  /** Daily Skill report: cells filled or corrected (weekly checks list old → new) */
  changes?: IcxChange[]
  /** Daily Skill report: number of changes, including any not listed */
  changeCount?: number
  createdAt: string
  finishedAt: string | null
  createdBy: string | null
}

/** Google Sheets ICX Automation needs but cannot find in Data Sources. */
export interface SheetCoverage {
  items: { year: number; level: 'missing' | 'upcoming'; kind: 'chat_report' | 'skill_report'; team: 'all' | 'internal' | 'outsource' }[]
  /** First day of the Daily chat report waiting for its sheet (YYYY-MM-DD) */
  waitingDaily: string | null
  /** First Skill report week waiting for its sheet ("y-m-w") */
  waitingWeek: string | null
}

export interface IcxStatus {
  configured: boolean
  /** ICX login saved (email shown, password never returned) */
  login: { email: string; savedAt: string } | null
  /** ICX_KEY secret present (needed to save the ICX password) */
  hasKey: boolean
  /** CRON_SECRET present (needed for the automatic run) */
  hasCron: boolean
  lastCronAt: string | null
  lastAutoDate: string | null
  config: IcxConfig
  targets: { kind: 'chat_report' | 'skill_report'; team: string; name: string; year: number; id: string; layout?: 'weekly' | 'daily' | null }[]
  active: IcxJobView | null
  history: IcxJobView[]
}

// ─────────────────────────── dates (Asia/Taipei) ───────────────────────────

export const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const MONTH_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export interface Ymd {
  y: number
  m: number
  d: number
}

const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`)
export const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`
export const ymdNum = (y: number, m: number, d: number) => y * 10000 + m * 100 + d
export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()

/** Calendar date and hour in Taipei for an instant. */
export function taipeiNow(at = new Date()): Ymd & { h: number } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Taipei', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23' }).formatToParts(at).map((x) => [x.type, x.value]),
  )
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour }
}

export function addDays(t: Ymd, n: number): Ymd {
  const dt = new Date(Date.UTC(t.y, t.m - 1, t.d + n))
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() }
}

export function parseYmd(s: string): Ymd | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return null
  const t = { y: +m[1], m: +m[2], d: +m[3] }
  return t.m >= 1 && t.m <= 12 && t.d >= 1 && t.d <= daysInMonth(t.y, t.m) ? t : null
}

/** Weeks: 1-7 / 8-14 / 15-21 / 22-end of month (Feb and leap years handled). */
export function weekRanges(y: number, m: number) {
  const last = daysInMonth(y, m)
  return [
    { week: 1, start: 1, end: 7 },
    { week: 2, start: 8, end: 14 },
    { week: 3, start: 15, end: 21 },
    { week: 4, start: 22, end: last },
  ]
}

/** The part of a week that has started, up to today. Null when it has not started. */
export function weekSpan(y: number, m: number, w: number, today: Ymd) {
  const range = weekRanges(y, m)[w - 1]
  const todayNum = ymdNum(today.y, today.m, today.d)
  if (ymdNum(y, m, range.start) > todayNum) return null
  const end = ymdNum(y, m, range.end) > todayNum ? today.d : range.end
  return { range, start: range.start, end }
}

/** The week that ended most recently before today: on the 8th → Week 1, 15th → Week 2, 22nd → Week 3, 1st → last month's Week 4. */
export function lastFinishedWeek(today: Ymd): { y: number; m: number; w: number } {
  if (today.d >= 22) return { y: today.y, m: today.m, w: 3 }
  if (today.d >= 15) return { y: today.y, m: today.m, w: 2 }
  if (today.d >= 8) return { y: today.y, m: today.m, w: 1 }
  const p = addDays({ y: today.y, m: today.m, d: 1 }, -1)
  return { y: p.y, m: p.m, w: 4 }
}

/**
 * When the next automatic run of a report happens and which data it writes (Taipei time).
 * Daily chat report: every day at the hour, writing the day before.
 * Skill report: on the 1st, 8th, 15th and 22nd at the hour, writing the week that just ended.
 * Null when the automatic run of that report is off.
 */
export function nextAutoRun(
  cfg: IcxConfig,
  kind: IcxJobKind,
  now: Ymd & { h: number },
  lastAutoDate: string | null = null,
): { day: Ymd; date?: Ymd; week?: { y: number; m: number; w: number }; year: number; soon?: boolean } | null {
  if (!cfg.autoEnabled || !(kind === 'daily' ? cfg.autoDaily : cfg.autoSkill)) return null
  for (let i = 0; i < 40; i++) {
    const day = addDays(now, i)
    // Past the hour today: if today's automatic run has not happened yet, the next cron check does it.
    const soon = i === 0 && now.h >= cfg.autoHour
    if (soon && lastAutoDate === ymd(now.y, now.m, now.d)) continue
    if (kind === 'daily') {
      const date = addDays(day, -1)
      return { day, date, year: date.y, soon }
    }
    if ([1, 8, 15, 22].includes(day.d)) {
      const week = lastFinishedWeek(day)
      return { day, week, year: week.y, soon }
    }
  }
  return null
}

// ─────────────────────────── sheet helpers ───────────────────────────

export function colToNum(col: string): number {
  let n = 0
  for (const ch of col.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n
}

export function numToCol(n: number): string {
  let s = ''
  while (n > 0) {
    const r = (n - 1) % 26
    s = String.fromCharCode(65 + r) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

/** Month tab of the Daily chat report: "Jun", "June", "Jun 2026", "June 2026" (any case). */
export function findChatMonthTab(tabs: string[], m: number, y: number): string | null {
  const wanted = [MONTH_ABBR[m - 1], MONTH_FULL[m - 1], `${MONTH_ABBR[m - 1]} ${y}`, `${MONTH_FULL[m - 1]} ${y}`].map((s) => s.toLowerCase())
  return tabs.find((t) => wanted.includes(t.trim().toLowerCase())) ?? null
}

/** Month tab of the Skill report: "Jan" … "Dec" (spaces and case ignored). */
export function findSkillMonthTab(tabs: string[], m: number): string | null {
  return tabs.find((t) => t.trim().toLowerCase() === MONTH_ABBR[m - 1].toLowerCase()) ?? null
}

/** Rows whose column A says "Day -25" / "Day-25" / "Day 25". Values are column A, from row 1. */
export function dayRowMap(colA: unknown[]): Record<number, number> {
  const map: Record<number, number> = {}
  colA.forEach((v, i) => {
    const m = String(v ?? '').match(/day\s*-?\s*(\d{1,2})\b/i)
    if (m && !map[+m[1]]) map[+m[1]] = i + 1
  })
  return map
}

/** Skill report layout */
export const SKILL_FIRST_ROW = 3
export const SKILL_LAST_ROW = 40
export const SKILL_BLOCK_COLS = [4, 10, 16, 22] // Week 1–4 start columns: D, J, P, V
const STOP_WORDS = ['monthly', 'weekly', 'psd-id', 'psd id', 'cs name']

/** Last filled row of the weekly agent list (rows 3–40); stops at a header row such as "Monthly". */
export function lastDataRow(ab: unknown[][]): number {
  let last = SKILL_FIRST_ROW - 1
  for (let i = 0; i < ab.length; i++) {
    const a = String(ab[i]?.[0] ?? '').trim()
    const b = String(ab[i]?.[1] ?? '').trim()
    if (STOP_WORDS.includes(a.toLowerCase()) || STOP_WORDS.includes(b.toLowerCase())) break
    if (a || b) last = SKILL_FIRST_ROW + i
  }
  return last
}

// ─────────────────────────── agent matching ───────────────────────────

export interface LeaderboardAgent {
  agent_name?: string
  [k: string]: unknown
}

export const FIELD_TOTAL_CHAT = 'assigned_chats' // ICX "Assigned"
export const FIELD_FRT = 'frt_sec' // ICX "Avg. First Resp."
export const FIELD_MRT = 'srt_sec' // ICX "Avg. Sub. Resp."
export const FIELD_AHT = 'ht_sec' // ICX "Avg. Handling"
const CSAT_FIELDS = ['avg_csat_score', 'csat_score']
const CSAT_COUNT_RE = /(csat|rating|rated|survey|feedback).*(count|num|total|responses|qty)|(count|num|total|responses|qty).*(csat|rating|rated|survey|feedback)/i

const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/** Lowercase, ignore spaces / dots / dashes / underscores. */
export const norm = (s: unknown) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[\s._-]+/g, '')
    .trim()

/** Name variants: full / nickname in brackets / name before brackets. */
export function nameKeys(s: string): string[] {
  const keys = [norm(s)]
  const m = String(s ?? '').match(/^(.*?)\s*\((.*?)\)\s*$/)
  if (m) keys.push(norm(m[2]), norm(m[1]))
  return keys.filter((k, i, arr) => k && arr.indexOf(k) === i)
}

export function detectCsatField(agents: LeaderboardAgent[]): string {
  for (const f of CSAT_FIELDS) if (agents.some((a) => a[f] !== undefined)) return f
  for (const a of agents) for (const k of Object.keys(a)) if (/csat/i.test(k)) return k
  return ''
}

export function detectCsatCountField(agents: LeaderboardAgent[], csatKey: string): string {
  for (const a of agents) for (const k of Object.keys(a)) if (k !== csatKey && CSAT_COUNT_RE.test(k) && Number.isFinite(Number(a[k]))) return k
  return ''
}

export interface AgentStats {
  name: string
  total: number
  frt: number
  mrt: number
  aht: number
  csat: number
}

const AMBIGUOUS = Symbol('ambiguous')
type IndexEntry = AgentStats | typeof AMBIGUOUS

export interface ApiMap {
  index: Map<string, IndexEntry>
  byName: Map<string, AgentStats>
  csatKey: string
  csatCountKey: string
}

/**
 * The same agent appearing in several teams / days is merged: chats are added;
 * FRT / MRT / AHT are averaged weighted by chats; CSAT weighted by the number of
 * ratings when ICX gives it, otherwise by chats. 0 / empty CSAT = no rating.
 */
export function buildApiMap(agents: LeaderboardAgent[]): ApiMap {
  const csatKey = detectCsatField(agents)
  const csatCountKey = detectCsatCountField(agents, csatKey)
  // Times are averaged weighted by chats, over the rows that have a value: a day with chats but
  // 0 / empty FRT, MRT or AHT (nothing answered or closed yet) is left out of that average, as ICX
  // does for a whole week. With one row per agent (whole-week request) the value is ICX's own.
  type Acc = { name: string; total: number; sum: Record<'frt' | 'mrt' | 'aht', number>; wt: Record<'frt' | 'mrt' | 'aht', number>; cs: number; cw: number }
  const acc = new Map<string, Acc>()
  const FIELDS = { frt: FIELD_FRT, mrt: FIELD_MRT, aht: FIELD_AHT } as const
  for (const ag of agents) {
    const raw = String(ag.agent_name ?? '').trim()
    if (!raw) continue
    const key = norm(raw)
    const total = num(ag[FIELD_TOTAL_CHAT])
    const w = total || 1
    let s = acc.get(key)
    if (!s) acc.set(key, (s = { name: raw, total: 0, sum: { frt: 0, mrt: 0, aht: 0 }, wt: { frt: 0, mrt: 0, aht: 0 }, cs: 0, cw: 0 }))
    s.total += total
    for (const f of ['frt', 'mrt', 'aht'] as const) {
      const v = num(ag[FIELDS[f]])
      if (v > 0) {
        s.sum[f] += v * w
        s.wt[f] += w
      }
    }
    const cs = csatKey ? num(ag[csatKey]) : 0
    const cw = csatCountKey ? num(ag[csatCountKey]) : w
    if (cs > 0 && cw > 0) {
      s.cs += cs * cw
      s.cw += cw
    }
  }
  const byName = new Map<string, AgentStats>()
  const index = new Map<string, IndexEntry>()
  for (const [key, s] of acc) {
    const avg = (f: 'frt' | 'mrt' | 'aht') => (s.wt[f] ? s.sum[f] / s.wt[f] : 0)
    const stats: AgentStats = { name: s.name, total: s.total, frt: avg('frt'), mrt: avg('mrt'), aht: avg('aht'), csat: s.cw ? s.cs / s.cw : 0 }
    byName.set(key, stats)
    for (const k of nameKeys(s.name)) {
      const hit = index.get(k)
      if (!hit) index.set(k, stats)
      else if (hit !== stats) index.set(k, AMBIGUOUS) // two different agents share this key
    }
  }
  return { index, byName, csatKey, csatCountKey }
}

export function findAgent(map: ApiMap, sheetName: string, aliases: IcxAlias[]): { stats: AgentStats | null; ambiguous: boolean } {
  const keys: string[] = []
  const alias = aliases.find((a) => a.sheetName === sheetName) ?? aliases.find((a) => norm(a.sheetName) === norm(sheetName))
  if (alias) keys.push(norm(alias.icxName))
  keys.push(...nameKeys(sheetName))
  let ambiguous = false
  for (const k of keys) {
    const hit = map.index.get(k)
    if (hit === AMBIGUOUS) {
      ambiguous = true
      continue
    }
    if (hit) return { stats: hit, ambiguous: false }
  }
  return { stats: null, ambiguous }
}

// ─────────────────────────── Daily Skill report (2027 layout) ───────────────────────────

/** An agent of the Daily Skill report's Total Summary (rows 4–34 of every month tab). */
export interface SheetAgent {
  id: string
  staff: string
  cs: string
  /** Team as written in the sheet: "CX" or "INDIA" */
  team: string
}

const nameWords = (s: string): string[] =>
  String(s ?? '')
    .toLowerCase()
    .match(/[a-z0-9]+/g) ?? []

function scoreIcxName(icxName: string, a: SheetAgent): number {
  const br = String(icxName).match(/^(.*?)\s*\((.*?)\)\s*$/)
  const main = nameWords(br ? br[1] : icxName)
  const nick = br ? nameWords(br[2]) : []
  const full = nameWords(icxName).join('')
  const cs = nameWords(a.cs).join('')
  const staffW = nameWords(a.staff)
  const staff = staffW.join('')
  if (!full) return 0
  if ((cs && (main.join('') === cs || nick.join('') === cs || full === cs)) || (staff && (full === staff || main.join('') === staff || nick.join('') === staff))) return 5
  if (main.length && staff && main.every((w) => w.length >= 3 && staff.includes(w))) return 4 // "Kumar (Rina)" → ASHOK VIJAY KUMAR
  if (nick.length && staffW.length && nick.every((w) => staffW.includes(w))) return 3 // "Neel (Ravi)" → Ravi Shankar
  return 0
}

/**
 * Which Total Summary agent an ICX agent name belongs to: an alias (ICX Automation settings) first,
 * then the Cs Name, the staff name, the nickname in brackets. -1 = not found, -2 = two agents fit equally.
 */
export function matchIcxToSheet(icxName: string, agents: SheetAgent[], aliases: IcxAlias[]): number {
  const n = norm(icxName)
  const al = aliases.filter((x) => norm(x.icxName) === n).map((x) => norm(x.sheetName))
  if (al.length) {
    const hit = agents.findIndex((a) => al.includes(norm(a.cs)) || al.includes(norm(a.staff)) || al.includes(norm(`${a.staff} (${a.cs})`)) || al.includes(norm(a.id)))
    if (hit >= 0) return hit
  }
  let best = -1
  let score = 0
  let tie = false
  agents.forEach((a, i) => {
    const sc = scoreIcxName(icxName, a)
    if (!sc) return
    if (sc > score) {
      best = i
      score = sc
      tie = false
    } else if (sc === score) tie = true
  })
  return tie ? -2 : best
}

/** Day blocks of a Daily Skill month tab from columns A–D: block i (day i+1) = rows after a "Date" header up to "Day N Total". */
export function dayBlocks(colA: unknown[], colD: unknown[]): { day: number; first: number; last: number }[] {
  const heads: number[] = []
  const totals = new Map<number, number>()
  const n = Math.max(colA.length, colD.length)
  for (let i = 0; i < n; i++) {
    if (
      String(colA[i] ?? '')
        .trim()
        .toLowerCase() === 'date'
    )
      heads.push(i + 1)
    const m = String(colD[i] ?? '')
      .trim()
      .match(/^day\s*(\d+)\s*total$/i)
    if (m) totals.set(+m[1], i + 1)
  }
  return heads.map((h, i) => ({ day: i + 1, first: h + 1, last: (totals.get(i + 1) ?? h + 36) - 1 })).filter((b) => b.last >= b.first)
}

/** Seconds → TEXT "Xm Ys" (same as typing it by hand) so the Monthly formulas keep working. */
export function secToText(sec: number): string {
  const s = Math.round(num(sec))
  return `${Math.floor(s / 60)}m ${s % 60}s`
}

export function csatValue(score: number, display: CsatDisplay): number {
  if (display === 'out_of_5') return score / 5
  if (display === 'score') return score
  return score / 100 // 'as_sheet'
}

export const csatPattern = (display: CsatDisplay) => (display === 'score' ? '0.00' : '0.00%')

/** Show nicknames only, at most 4 names. */
export function shortList(names: string[]): string {
  const short = names.map((n) => String(n).match(/\((.*?)\)/)?.[1] ?? n)
  return short.length > 4 ? `${short.slice(0, 4).join(', ')} +${short.length - 4}` : short.join(', ')
}

export type ImportScriptKind = 'daily' | 'skill_internal' | 'skill_outsource'

export const IMPORT_SCRIPT_LABELS: Record<ImportScriptKind, string> = {
  daily: 'Daily chat report (BotAgentReport.gs)',
  skill_internal: 'Skill report — Internal (WeeklyReport.gs)',
  skill_outsource: 'Skill report — Outsource (WeeklyReport.gs)',
}

/**
 * Reads the SETTINGS block of one of the existing Apps Scripts (pasted by an Owner) into the
 * config, so nothing has to be typed twice. The Owner says which script it is: the Daily chat
 * report script gives the brands; a Skill report script gives its team(s), written to the
 * Internal or Outsource sheet as chosen, and the name aliases. Only plain values are read; the
 * script is never run.
 */
export function importFromAppsScript(text: string, base: IcxConfig, kind: ImportScriptKind): { config: IcxConfig; found: string[]; problem: string | null } {
  const cfg: IcxConfig = { ...base, brands: [...base.brands], teams: base.teams.map((t) => ({ ...t })), aliases: [...base.aliases] }
  const found: string[] = []
  const hasBrands = /BRANDS_\s*=\s*\[/.test(text)
  const hasTeams = /TEAM_IDS_\s*=\s*\[/.test(text)
  if (kind === 'daily' && !hasBrands)
    return {
      config: base,
      found,
      problem: hasTeams
        ? 'This looks like a Skill report script (it has TEAM_IDS_). Choose Skill report above, or paste the Daily chat report script.'
        : 'No BRANDS_ found — paste the Daily chat report script (BotAgentReport.gs).',
    }
  if (kind !== 'daily' && !hasTeams)
    return {
      config: base,
      found,
      problem: hasBrands
        ? 'This looks like the Daily chat report script (it has BRANDS_). Choose Daily chat report above, or paste a Skill report script.'
        : 'No TEAM_IDS_ found — paste a Skill report script (WeeklyReport.gs).',
    }

  const url = text.match(/BASE_URL_\s*=\s*['"]([^'"]+)['"]/)
  if (url) {
    cfg.baseUrl = url[1].replace(/\/+$/, '')
    found.push('ICX API address')
  }
  const ws = text.match(/WORKSPACE_ID_\s*=\s*['"]([^'"]+)['"]/)
  if (ws) {
    cfg.workspaceId = ws[1]
    found.push('workspace ID')
  }

  if (kind === 'daily') {
    const brands: IcxBrand[] = []
    for (const m of (text.match(/BRANDS_\s*=\s*\[([\s\S]*?)\];/)?.[1] ?? '').matchAll(/name:\s*['"]([^'"]+)['"]\s*,\s*bot:\s*['"]([^'"]+)['"]\s*,\s*agentCol:\s*(\d+)\s*,\s*botCol:\s*(\d+)/g)) {
      brands.push({ name: m[1], botId: m[2], agentCol: numToCol(+m[3]), botCol: numToCol(+m[4]) })
    }
    if (brands.length) {
      cfg.brands = brands
      found.push(`${brands.length} brand(s)`)
    }
    return { config: cfg, found, problem: brands.length ? null : 'BRANDS_ is there but no brand could be read.' }
  }

  const sheet = kind === 'skill_internal' ? 'internal' : 'outsource'
  let teams = 0
  for (const line of (text.match(/TEAM_IDS_\s*=\s*\[([\s\S]*?)\];/)?.[1] ?? '').split('\n')) {
    const m = line.match(/['"]([0-9a-fA-F-]{8,64})['"]\s*,?\s*(?:\/\/\s*(.*))?/)
    if (!m) continue
    const existing = cfg.teams.find((t) => t.id === m[1])
    if (existing) existing.sheet = sheet
    else cfg.teams.push({ id: m[1], name: (m[2] ?? '').trim() || `Team ${cfg.teams.length + 1}`, sheet })
    teams++
  }
  if (teams) found.push(`${teams} team(s) → ${sheet === 'internal' ? 'Internal' : 'Outsource'}`)
  let aliasCount = 0
  for (const m of (text.match(/NAME_ALIASES_\s*=\s*\{([\s\S]*?)\};/)?.[1] ?? '').matchAll(/['"]([^'"]+)['"]\s*:\s*['"]([^'"]+)['"]/g)) {
    if (!cfg.aliases.some((a) => a.sheetName === m[1])) {
      cfg.aliases.push({ sheetName: m[1], icxName: m[2] })
      aliasCount++
    }
  }
  if (aliasCount) found.push(`${aliasCount} name alias(es)`)
  const csat = text.match(/CSAT_DISPLAY_\s*=\s*['"](as_sheet|out_of_5|score)['"]/)
  if (csat) cfg.csatDisplay = csat[1] as CsatDisplay
  return { config: cfg, found, problem: teams ? null : 'TEAM_IDS_ is there but no team ID could be read.' }
}
