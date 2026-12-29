/**
 * Report data model: every figure, sentence and table row the interactive
 * report shows, computed here with shared/kpi.ts (the same functions as the
 * dashboard). The report's own script only lays this out, sorts, filters and
 * switches teams; it never calculates, so a report cannot disagree with the
 * dashboard.
 */
import { BRANDS, type Dataset, type Team } from '../../shared/types'
import { addDays, daysBetween, eachDay, previousPeriod, weekdayIndex, WEEKDAYS, type DateRange } from '../../shared/dates'
import {
  SLA_TARGETS,
  TARGETS,
  byBrand,
  byDate,
  byMonth,
  containmentStatus,
  countBy,
  filterDaily,
  mistakesInRange,
  pctChange,
  ptsChange,
  slaCompliance,
  slaStatus,
  summariseAgents,
  teamSummary,
  volumeTotals,
  weekdayProfile,
  weeksForRange,
  slaRowsForRange,
  type SlaMetric,
} from '../../shared/kpi'
import { fmtDate, fmtDuration, fmtInt, fmtMonth, fmtPct, fmtTarget } from '../lib/format'
import { DEF } from '../lib/definitions'

export type ReportKind = 'daily' | 'weekly' | 'monthly' | 'custom'
export type ReportSection = 'volume' | 'automation' | 'sla' | 'qa' | 'peaks'
export type TeamKey = 'all' | Team

export const KIND_LABEL: Record<ReportKind, string> = { daily: 'Daily Report', weekly: 'Weekly Report', monthly: 'Monthly Report', custom: 'Management Report' }
export const SECTION_LABEL: Record<ReportSection, string> = { volume: 'Conversation volume', automation: 'Automation', sla: 'SLA performance', qa: 'QA mistakes', peaks: 'Peaks & valleys' }

// ------------------------------------------------------------------ model shapes (JSON-safe)

/** A change vs an earlier period. tone: g = better, b = worse, n = no change / no data. */
export interface DeltaM {
  text: string
  tone: 'g' | 'b' | 'n'
  dir: 'up' | 'down' | 'flat'
  label: string
}
export interface TileM {
  label: string
  value: string
  deltas: DeltaM[]
  note?: string
  /** Section the tile opens when clicked */
  jump?: string
  explain?: string
}
/** A table cell: t = text shown, v = value used for sorting, c = style (good, bad, warn, muted, strong, pill-good…) */
export interface CellM {
  t: string
  v?: number | string | null
  c?: string
  href?: string
}
export interface TableM {
  id: string
  title?: string
  cols: { label: string; right?: boolean }[]
  rows: { cells: CellM[]; agent?: string }[]
  search?: string
  empty?: string
}
export interface ChartM {
  labels: string[]
  long: string[]
  series: { name: string; color: string; values: (number | null)[] }[]
}
/** SLA daily trend: one metric shown at a time, team average per day with its target. */
export interface TrendM {
  labels: string[]
  long: string[]
  metrics: { name: string; color: string; target: number; values: (number | null)[] }[]
  /** Tooltip lines per day */
  detail: string[][]
}
export interface SectionM {
  id: ReportSection
  title: string
  intro: string
  findings: string[]
  tiles: TileM[]
  chart?: ChartM
  trend?: TrendM
  tables: TableM[]
}
export interface AgentM {
  key: string
  id: string
  name: string
  team: string
  status: { t: string; c: string }
  tiles: TileM[]
  weeks: TableM
  mistakes: TableM
}
export interface TeamModel {
  summary: TileM[]
  findings: string[]
  sections: SectionM[]
  agents: Record<string, AgentM>
}
export interface ReportModel {
  kind: ReportKind
  title: string
  kindLabel: string
  period: string
  subtitle: string
  generated: string
  synced: string | null
  file: string
  teams: Partial<Record<TeamKey, TeamModel>>
  teamOrder: TeamKey[]
  initialTeam: TeamKey
  glossary: { term: string; text: string }[]
}

export interface ReportInput {
  kind: ReportKind
  range: DateRange
  team: TeamKey
  sections: ReportSection[]
  data: Dataset
  generatedBy: string
  generatedAt: Date
}

// ------------------------------------------------------------------ helpers

/** Team average per day (weighted by chats) of FRT / MRT / AHT, from the daily rows. Undefined when the period has none. */
function slaTrend(data: Dataset, range: DateRange): TrendM | undefined {
  const rows = (data.agentDaily ?? []).filter((d) => d.date >= range.from && d.date <= range.to)
  if (!rows.length) return undefined
  const days = eachDay(range)
  const sums = days.map((iso) => {
    const rs = rows.filter((r) => r.date === iso)
    const chats = rs.reduce((n, r) => n + r.chats, 0)
    const avg = (f: 'frtSec' | 'mrtSec' | 'ahtSec' | 'csatRate') => {
      const w = rs.filter((r) => r[f] !== null)
      const c = w.reduce((n, r) => n + r.chats, 0)
      return c ? w.reduce((n, r) => n + (r[f] as number) * r.chats, 0) / c : null
    }
    return { chats, frt: avg('frtSec'), mrt: avg('mrtSec'), aht: avg('ahtSec'), csat: avg('csatRate') }
  })
  return {
    labels: days.map((d) => fmtDate(d, { day: 'numeric', month: 'short' })),
    long: days.map((d) => fmtDate(d, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })),
    metrics: [
      { name: 'FRT', color: '#f97316', target: SLA_TARGETS.frtSec, values: sums.map((x) => x.frt) },
      { name: 'MRT', color: '#2563eb', target: SLA_TARGETS.mrtSec, values: sums.map((x) => x.mrt) },
      { name: 'AHT', color: '#db2777', target: SLA_TARGETS.ahtSec, values: sums.map((x) => x.aht) },
    ],
    detail: sums.map((x) => (x.chats ? [`Chats ${fmtInt(x.chats)}`, `FRT ${fmtDuration(x.frt)} · MRT ${fmtDuration(x.mrt)}`, `AHT ${fmtDuration(x.aht)} · CSAT ${fmtPct(x.csat, 2)}`] : ['No chats'])),
  }
}

const COLORS = { total: '#111827', agent: '#2563eb', bot: '#ea7a1a' }

function delta(value: number | null, unit: 'pct' | 'pts' | 'sec', label: string, lowerIsBetter = false): DeltaM {
  if (value === null) return { text: 'no prior data', tone: 'n', dir: 'flat', label: '' }
  const flat = unit === 'sec' ? Math.abs(value) < 0.5 : unit === 'pts' ? Math.abs(value) < 0.05 : Math.abs(value) < 0.0005
  const abs = Math.abs(value)
  const text = unit === 'pct' ? `${(abs * 100).toFixed(1)}%` : unit === 'pts' ? `${abs.toFixed(1)} pts` : `${abs.toFixed(0)}s`
  const better = lowerIsBetter ? value < 0 : value > 0
  return { text, tone: flat ? 'n' : better ? 'g' : 'b', dir: flat ? 'flat' : value > 0 ? 'up' : 'down', label }
}
const secDiff = (a: number | null, b: number | null) => (a !== null && b !== null ? a - b : null)
const n = (t: string, v: number | null | undefined, c?: string): CellM => ({ t, v: v ?? null, c })
const txt = (t: string, c?: string): CellM => ({ t, v: t, c })
const pct = (v: number | null) => (v === null ? null : Math.round(v * 1000) / 10)
/** "up 12.3%" / "down 4.0%" / "unchanged" */
function moved(v: number | null, unit: 'pct' | 'pts'): string {
  if (v === null) return ''
  const flat = unit === 'pts' ? Math.abs(v) < 0.05 : Math.abs(v) < 0.0005
  if (flat) return 'unchanged'
  const abs = unit === 'pct' ? `${(Math.abs(v) * 100).toFixed(1)}%` : `${Math.abs(v).toFixed(1)} pts`
  return `${v > 0 ? 'up' : 'down'} ${abs}`
}
const stamp = (d: Date) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(d) + ' GMT+8'

function previousMonth(r: DateRange): DateRange {
  const [y, m] = r.from.split('-').map(Number)
  const py = m === 1 ? y - 1 : y
  const pm = m === 1 ? 12 : m - 1
  const last = new Date(Date.UTC(py, pm, 0)).getUTCDate()
  const to = Math.min(last, 1 + daysBetween(r.from, r.to))
  const mm = String(pm).padStart(2, '0')
  return { from: `${py}-${mm}-01`, to: `${py}-${mm}-${String(to).padStart(2, '0')}` }
}

export function periodLabel(kind: ReportKind, r: DateRange): string {
  if (kind === 'daily') return fmtDate(r.from, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  if (kind === 'monthly') return fmtMonth(r.from.slice(0, 7), 'long')
  return `${fmtDate(r.from)} – ${fmtDate(r.to)}`
}

export function reportFileName(kind: ReportKind, r: DateRange, team: TeamKey): string {
  const period = kind === 'daily' ? r.from : kind === 'monthly' ? r.from.slice(0, 7) : `${r.from}_to_${r.to}`
  return `HeyVIP ${KIND_LABEL[kind]} ${period}${team === 'all' ? '' : ` ${team}`}.html`
}

/** Agent names in the Mistake report are short ("Ravi"); the Skill report has "Ravi (Rani)". */
/**
 * Links a name in the Mistake report (often the full name, e.g. "Ravi Shankar", "ASHOK VIJAYAN",
 * "Kumar Anil") to an agent of the Skill report ("Neel (Ravi)", "Ashok Vijay (Rina)",
 * "Anil Kumar (Mira)"). Case, spaces and word order are ignored and the nickname in brackets
 * counts. The strongest match wins; an agent of the same team is preferred; a tie between two
 * different agents links to nobody rather than to the wrong person.
 */
const words = (s: string): string[] => s.toLowerCase().match(/[a-z0-9]+/g) ?? []
function nameScore(skillName: string, mistakeName: string): number {
  const m = words(mistakeName)
  if (!m.length) return 0
  const mJoined = m.join('')
  const br = skillName.match(/^(.*?)\s*\((.*?)\)\s*$/)
  const main = words(br ? br[1] : skillName)
  const nick = br ? words(br[2]) : []
  if (main.join('') === mJoined || nick.join('') === mJoined) return 5 // same name
  if (main.length && main.every((w) => w.length >= 3 && mJoined.includes(w))) return 4 // "Ashok Vijay" in "ASHOK VIJAYAN"
  if (nick.length && nick.every((w) => m.includes(w))) return 3 // "(Ravi)" in "Ravi Shankar"
  const sJoined = [...main, ...nick].join('')
  if (m.every((w) => w.length >= 3 && sJoined.includes(w))) return 2 // "David" in "David (David Paul)"
  return 0
}
function matchAgent<T extends { agentName: string; team: string; agentId?: string }>(agents: T[], mistakeName: string, team?: string, agentId?: string | null): T | null {
  // The Mistake report's Dropdown gives the PSD-ID: that link wins over the name.
  if (agentId) {
    const byId = agents.filter((a) => a.agentId === agentId && (!team || a.team === team))
    if (byId.length === 1) return byId[0]
    const hit = byId.length > 1 ? matchAgent(byId, mistakeName) : null
    if (hit) return hit
  }
  let best: T | null = null
  let bestScore = 0
  let tie = false
  for (const a of agents) {
    const sc = nameScore(a.agentName, mistakeName) * 2 + (team && a.team === team ? 1 : 0)
    if (sc <= 1) continue
    if (sc > bestScore) {
      best = a
      bestScore = sc
      tie = false
    } else if (sc === bestScore && best && (best.agentName !== a.agentName || best.team !== a.team)) tie = true
  }
  return tie ? null : best
}

const statusCell = (s: ReturnType<typeof slaStatus>) =>
  s === 'good' ? { t: 'Good', c: 'pill-good' } : s === 'normal' ? { t: 'Normal', c: 'pill-warn' } : s === 'average' ? { t: 'Average', c: 'pill-bad' } : { t: 'N/A', c: 'muted' }
const slaCell = (m: SlaMetric, v: number | null): CellM => n(fmtDuration(v), v, v === null ? 'muted' : v <= SLA_TARGETS[m] ? 'good' : 'bad')

// ------------------------------------------------------------------ build

export function buildModel(input: ReportInput): ReportModel {
  const { kind, range, data } = input
  const prev = kind === 'daily' ? { from: addDays(range.from, -1), to: addDays(range.from, -1) } : kind === 'monthly' ? previousMonth(range) : previousPeriod(range)
  const prevLabel = kind === 'daily' ? 'vs previous day' : kind === 'monthly' ? 'vs previous month' : 'vs previous period'
  const prevNoun = kind === 'daily' ? 'the previous day' : kind === 'monthly' ? 'the previous month' : 'the previous period of the same length'
  const wd = WEEKDAYS[weekdayIndex(range.from)]
  const lastWeekDay = { from: addDays(range.from, -7), to: addDays(range.from, -7) }

  const hasOutsource = data.agentWeekly.some((r) => r.team === 'Outsource') || data.mistakes.some((r) => r.team === 'Outsource')
  const teamOrder: TeamKey[] = hasOutsource ? ['all', 'Internal', 'Outsource'] : ['all']
  const teams: Partial<Record<TeamKey, TeamModel>> = {}
  for (const t of teamOrder) teams[t] = buildTeam(input, t, prev, prevLabel, prevNoun, wd, lastWeekDay)

  return {
    kind,
    title: `HeyVIP ${KIND_LABEL[kind]} · ${periodLabel(kind, range)}`,
    kindLabel: KIND_LABEL[kind],
    period: periodLabel(kind, range),
    subtitle: `INR Customer Service · ${fmtDate(range.from)}${range.to !== range.from ? ` – ${fmtDate(range.to)}` : ''} · GMT+8`,
    generated: `${stamp(input.generatedAt)} · ${input.generatedBy}`,
    synced: data.freshness.lastSuccessfulSync ? stamp(new Date(data.freshness.lastSuccessfulSync)) : null,
    file: reportFileName(kind, range, input.team),
    teams,
    teamOrder,
    initialTeam: teamOrder.includes(input.team) ? input.team : 'all',
    glossary: [
      { term: 'Total conversations', text: DEF.total },
      { term: 'Agent-handled', text: DEF.agent },
      { term: 'Bot-handled', text: DEF.bot },
      { term: 'Containment rate', text: `Bot-only chats ÷ all chats. Higher means the bot resolved more chats without an agent. Target ${Math.round(TARGETS.containment * 100)}%.` },
      { term: 'Avg per day', text: DEF.avgDaily },
      { term: 'FRT', text: `${DEF.frt} Target ≤ ${fmtTarget(SLA_TARGETS.frtSec)}.` },
      { term: 'MRT', text: `${DEF.mrt} Target ≤ ${fmtTarget(SLA_TARGETS.mrtSec)}.` },
      { term: 'AHT', text: `${DEF.aht} Target ≤ ${fmtTarget(SLA_TARGETS.ahtSec)}.` },
      { term: 'CSAT', text: DEF.csat },
      { term: 'SLA status', text: 'Good = meets all three targets (FRT, MRT, AHT); Normal = meets two; Average = meets one or none.' },
      { term: 'QA mistakes', text: DEF.qa },
      {
        term: 'Arrows',
        text: 'Green means the change is good, red means it is worse. More chats, more bot chats, a higher containment rate and a higher CSAT are good; more agent chats, longer response times and more mistakes are worse.',
      },
      { term: 'N/A', text: 'No data was recorded in the sheets for that item. It is never counted as zero.' },
    ],
  }
}

function buildTeam(input: ReportInput, team: TeamKey, prev: DateRange, prevLabel: string, prevNoun: string, wd: string, lastWeekDay: DateRange): TeamModel {
  const { kind, range, sections } = input
  const has = (s: ReportSection) => sections.includes(s) && !(s === 'peaks' && kind === 'daily')
  const data: Dataset =
    team === 'all'
      ? input.data
      : {
          ...input.data,
          agentWeekly: input.data.agentWeekly.filter((r) => r.team === team),
          agentDaily: input.data.agentDaily?.filter((r) => r.team === team),
          mistakes: input.data.mistakes.filter((r) => (r.team ?? 'Internal') === team),
        }

  const cur = filterDaily(data.daily, range)
  const pre = filterDaily(data.daily, prev)
  const v = volumeTotals(cur)
  const pv = volumeTotals(pre)
  const wk = volumeTotals(filterDaily(data.daily, lastWeekDay))
  const volD = (c: number | null, p: number | null, w: number | null, lower = false) =>
    kind === 'daily' ? [delta(pctChange(c, p), 'pct', prevLabel, lower), delta(pctChange(c, w), 'pct', `vs last ${wd}`, lower)] : [delta(pctChange(c, p), 'pct', prevLabel, lower)]
  const rateD = (c: number | null, p: number | null, w: number | null) =>
    kind === 'daily' ? [delta(ptsChange(c, p), 'pts', prevLabel), delta(ptsChange(c, w), 'pts', `vs last ${wd}`)] : [delta(ptsChange(c, p), 'pts', prevLabel)]

  const summary: TileM[] = [
    { label: 'Total conversations', value: fmtInt(v.total), deltas: volD(v.total, pv.total, wk.total), jump: 'volume', explain: DEF.total },
    { label: 'Agent-handled', value: fmtInt(v.agent), deltas: volD(v.agent, pv.agent, wk.agent, true), jump: 'volume', explain: DEF.agent },
    { label: 'Bot-handled', value: fmtInt(v.bot), deltas: volD(v.bot, pv.bot, wk.bot), jump: 'automation', explain: DEF.bot },
    {
      label: 'Containment rate',
      value: fmtPct(v.automationRate),
      deltas: rateD(v.automationRate, pv.automationRate, wk.automationRate),
      note: `Target ${Math.round(TARGETS.containment * 100)}%`,
      jump: 'automation',
      explain: 'Bot-only chats ÷ all chats.',
    },
  ]
  if (kind !== 'daily')
    summary.push({
      label: 'Avg per day',
      value: fmtInt(v.avgDaily),
      deltas: [delta(pctChange(v.avgDaily, pv.avgDaily), 'pct', prevLabel)],
      note: `${v.daysWithData} days with data`,
      jump: 'peaks',
      explain: DEF.avgDaily,
    })

  const findings: string[] = []
  if (v.total !== null)
    findings.push(
      `${fmtInt(v.total)} conversations${moved(pctChange(v.total, pv.total), 'pct') ? `, ${moved(pctChange(v.total, pv.total), 'pct')} vs ${prevNoun}` : ''}: ${fmtInt(v.agent)} handled by agents and ${fmtInt(v.bot)} by the bot only.`,
    )
  else findings.push('No conversation data was recorded for this period.')
  if (v.automationRate !== null) {
    const ok = containmentStatus(v.automationRate) === 'good'
    findings.push(
      `Containment rate ${fmtPct(v.automationRate)} is ${ok ? 'at or above' : 'below'} the ${Math.round(TARGETS.containment * 100)}% target${moved(ptsChange(v.automationRate, pv.automationRate), 'pts') ? ` (${moved(ptsChange(v.automationRate, pv.automationRate), 'pts')} vs ${prevNoun})` : ''}.`,
    )
  }

  const out: SectionM[] = []
  const agents: Record<string, AgentM> = {}

  // ---------------- volume
  if (has('volume')) {
    const chartRange = kind === 'daily' ? { from: addDays(range.from, -13), to: range.from } : range
    const days = eachDay(chartRange)
    const pts = byDate(filterDaily(data.daily, chartRange), days)
    const bNow = byBrand(cur, BRANDS)
    const bPrev = byBrand(pre, BRANDS)
    const top = [...bNow].sort((a, b) => (b.total ?? 0) - (a.total ?? 0))[0]
    const fs: string[] = []
    if (top?.total) fs.push(`${top.brand} is the largest brand with ${fmtInt(top.total)} conversations (${fmtPct(v.total ? top.total / v.total : null)} of all).`)
    const growth = bNow
      .map((b) => ({ b: b.brand, d: pctChange(b.total, bPrev.find((x) => x.brand === b.brand)?.total ?? null) }))
      .filter((x): x is { b: (typeof BRANDS)[number]; d: number } => x.d !== null)
      .sort((a, b) => b.d - a.d)
    if (growth.length > 1) fs.push(`Biggest change ${prevLabel}: ${growth[0].b} ${moved(growth[0].d, 'pct')}; smallest: ${growth[growth.length - 1].b} ${moved(growth[growth.length - 1].d, 'pct')}.`)
    const tables: TableM[] = [
      {
        id: 'brands',
        title: 'By brand',
        cols: [
          { label: 'Brand' },
          { label: 'Agent', right: true },
          { label: 'Bot', right: true },
          { label: 'Total', right: true },
          { label: 'Containment', right: true },
          { label: prevLabel, right: true },
        ],
        rows: bNow.map((b) => {
          const d = delta(pctChange(b.total, bPrev.find((x) => x.brand === b.brand)?.total ?? null), 'pct', '')
          return {
            cells: [
              txt(b.brand, 'strong'),
              n(fmtInt(b.agent), b.agent),
              n(fmtInt(b.bot), b.bot),
              n(fmtInt(b.total), b.total, 'strong'),
              n(fmtPct(b.automationRate), pct(b.automationRate)),
              {
                t: d.tone === 'n' && d.text === 'no prior data' ? '–' : `${d.dir === 'up' ? '▲' : d.dir === 'down' ? '▼' : '–'} ${d.text}`,
                v: pctChange(b.total, bPrev.find((x) => x.brand === b.brand)?.total ?? null),
                c: d.tone === 'g' ? 'good' : d.tone === 'b' ? 'bad' : 'muted',
              },
            ],
          }
        }),
      },
    ]
    if (kind !== 'daily')
      tables.push({
        id: 'days',
        title: 'Daily breakdown',
        cols: [{ label: 'Date' }, { label: 'Agent', right: true }, { label: 'Bot', right: true }, { label: 'Total', right: true }, { label: 'Containment', right: true }],
        rows: byDate(cur, eachDay(range)).map((p) => {
          const r = p.agent !== null && p.bot !== null && p.agent + p.bot > 0 ? p.bot / (p.agent + p.bot) : null
          return {
            cells: [
              { t: fmtDate(p.date, { weekday: 'short', day: 'numeric', month: 'short' }), v: p.date },
              n(fmtInt(p.agent), p.agent),
              n(fmtInt(p.bot), p.bot),
              n(fmtInt(p.total), p.total, 'strong'),
              n(fmtPct(r), pct(r)),
            ],
          }
        }),
      })
    out.push({
      id: 'volume',
      title: SECTION_LABEL.volume,
      intro: `How many chats came in and how they were split between agents and the bot${kind === 'daily' ? ', with the 14 days before for context' : ''}. Source: Weekly & monthly chat report. Chat volume covers both teams.`,
      findings: fs,
      tiles: [],
      chart: {
        labels: days.map((d) => fmtDate(d, { day: 'numeric', month: 'short' })),
        long: days.map((d) => fmtDate(d, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })),
        series: [
          { name: 'Total', color: COLORS.total, values: pts.map((p) => p.total) },
          { name: 'Agent', color: COLORS.agent, values: pts.map((p) => p.agent) },
          { name: 'Bot', color: COLORS.bot, values: pts.map((p) => p.bot) },
        ],
      },
      tables,
    })
  }

  // ---------------- automation
  if (has('automation')) {
    const status = (r: number | null): CellM => {
      const s = containmentStatus(r)
      return s === 'good' ? { t: 'Good', v: 1, c: 'pill-good' } : s === 'low' ? { t: 'Low', v: 0, c: 'pill-bad' } : { t: 'N/A', v: null, c: 'muted' }
    }
    const year = range.to.slice(0, 4)
    const months = byMonth(data.daily.filter((r) => r.date.startsWith(year) && r.date <= range.to))
    const brands = byBrand(cur, BRANDS)
    const fs: string[] = []
    const onTarget = months.filter((m) => containmentStatus(m.automationRate) === 'good').length
    if (months.length > 1) fs.push(`${onTarget} of ${months.length} months in ${year} reached the ${Math.round(TARGETS.containment * 100)}% target.`)
    const best = [...brands].filter((b) => b.automationRate !== null).sort((a, b) => (b.automationRate ?? 0) - (a.automationRate ?? 0))
    if (best.length > 1) fs.push(`Highest containment: ${best[0].brand} (${fmtPct(best[0].automationRate)}); lowest: ${best[best.length - 1].brand} (${fmtPct(best[best.length - 1].automationRate)}).`)
    const tables: TableM[] = [
      {
        id: 'auto-brands',
        title: 'By brand',
        cols: [{ label: 'Brand' }, { label: 'Bot', right: true }, { label: 'Agent', right: true }, { label: 'Containment', right: true }, { label: 'Status' }],
        rows: brands.map((b) => ({
          cells: [txt(b.brand, 'strong'), n(fmtInt(b.bot), b.bot), n(fmtInt(b.agent), b.agent), n(fmtPct(b.automationRate), pct(b.automationRate), 'strong'), status(b.automationRate)],
        })),
      },
    ]
    if (kind === 'monthly' || daysBetween(range.from, range.to) >= 27)
      tables.unshift({
        id: 'auto-months',
        title: `By month · ${year}`,
        cols: [{ label: 'Month' }, { label: 'Total', right: true }, { label: 'Agent', right: true }, { label: 'Bot', right: true }, { label: 'Containment', right: true }, { label: 'Status' }],
        rows: months.map((m) => ({
          cells: [
            { t: fmtMonth(m.month), v: m.month },
            n(fmtInt(m.total), m.total),
            n(fmtInt(m.agent), m.agent),
            n(fmtInt(m.bot), m.bot),
            n(fmtPct(m.automationRate), pct(m.automationRate), 'strong'),
            status(m.automationRate),
          ],
        })),
      })
    out.push({
      id: 'automation',
      title: SECTION_LABEL.automation,
      intro: `Containment rate = chats handled only by the bot ÷ all chats. A higher rate means the bot resolved more chats without an agent. Target ${Math.round(TARGETS.containment * 100)}%: Good at or above, Low below.`,
      findings: fs,
      tiles: [summary[3], summary[2]],
      tables,
    })
  }

  // ---------------- SLA
  if (has('sla')) {
    // Exact days where the Skill report has daily rows (2027); reporting weeks for weekly years (2026).
    const weeks = slaRowsForRange(data.agentWeekly, data.agentDaily, range)
    const detailWeeks = weeksForRange(data.agentWeekly, range)
    const dayRows = weeks.filter((w) => w.weekIndex === 0)
    const weekRows = weeks.filter((w) => w.weekIndex !== 0)
    const t = teamSummary(weeks)
    const pt = teamSummary(slaRowsForRange(data.agentWeekly, data.agentDaily, prev))
    const list = summariseAgents(weeks)
      .filter((a) => (a.chats ?? 0) > 0)
      .sort((a, b) => (b.chats ?? 0) - (a.chats ?? 0))
    const comp = slaCompliance(list)
    const mistakes = mistakesInRange(data.mistakes, range)
    const target = (m: SlaMetric) => `Target ≤ ${fmtTarget(SLA_TARGETS[m])}`
    const spanOf = (rows: typeof weeks) =>
      rows.length
        ? `${fmtDate(rows.reduce((a, w) => (w.weekStart < a ? w.weekStart : a), rows[0].weekStart))} – ${fmtDate(rows.reduce((a, w) => (w.weekEnd > a ? w.weekEnd : a), rows[0].weekEnd))}`
        : null
    const dayCount = new Set(dayRows.map((d) => d.weekStart)).size
    const how = dayRows.length
      ? `for exactly the days in this period (${spanOf(dayRows)}, ${dayCount} ${dayCount === 1 ? 'day' : 'days'} with data) and weighted by each day's chats${weekRows.length ? `; the part from a weekly Skill report uses the reporting weeks that overlap the period (${spanOf(weekRows)}), weighted by each week's chats` : ''}`
      : `averaged over the reporting weeks that overlap this period${spanOf(weekRows) ? ` (${spanOf(weekRows)})` : ''} and weighted by each week's chats`
    const counts = { good: 0, normal: 0, average: 0 }
    for (const a of list) {
      const s = slaStatus(a)
      if (s) counts[s]++
    }
    const fs: string[] = []
    if (list.length) {
      fs.push(`${counts.good} of ${list.length} agents meet all three targets; ${counts.normal} meet two; ${counts.average} meet one or none.`)
      fs.push(`Team averages: FRT ${fmtDuration(t.frtSec)}, MRT ${fmtDuration(t.mrtSec)}, AHT ${fmtDuration(t.ahtSec)}, CSAT ${fmtPct(t.csatRate, 2)}.`)
      const slow = [...list].filter((a) => a.ahtSec !== null).sort((a, b) => (b.ahtSec ?? 0) - (a.ahtSec ?? 0))[0]
      if (slow && slow.ahtSec !== null && slow.ahtSec > SLA_TARGETS.ahtSec)
        fs.push(`Longest handling time: ${slow.agentName} at ${fmtDuration(slow.ahtSec)} (target ${fmtTarget(SLA_TARGETS.ahtSec)}).`)
    } else fs.push('No Skill report weeks with chats overlap this period.')

    for (const a of list) {
      const key = `${a.team}|${a.agentId}`
      const aw = detailWeeks.filter((w) => w.agentId === a.agentId && w.team === a.team).sort((x, y) => x.weekStart.localeCompare(y.weekStart))
      const ad = dayRows.filter((w) => w.agentId === a.agentId && w.team === a.team).length
      const am = mistakes.filter((m) => matchAgent(list, m.agentName, m.team, m.agentId) === a).sort((x, y) => y.date.localeCompare(x.date))
      agents[key] = {
        key,
        id: a.agentId,
        name: a.agentName,
        team: a.team,
        status: statusCell(slaStatus(a)),
        tiles: [
          { label: 'Chats', value: fmtInt(a.chats), deltas: [], note: ad ? `${ad} ${ad === 1 ? 'day' : 'days'} with chats` : `${aw.length} reporting weeks` },
          { label: 'FRT', value: fmtDuration(a.frtSec), deltas: [], note: target('frtSec') },
          { label: 'MRT', value: fmtDuration(a.mrtSec), deltas: [], note: target('mrtSec') },
          { label: 'AHT', value: fmtDuration(a.ahtSec), deltas: [], note: target('ahtSec') },
          { label: 'CSAT', value: fmtPct(a.csatRate, 2), deltas: [], note: 'Rating rate' },
          { label: 'QA findings', value: String(am.length), deltas: [], note: 'In this period' },
        ],
        weeks: {
          id: `w-${key}`,
          title: 'Weekly detail',
          cols: [{ label: 'Week' }, { label: 'Chats', right: true }, { label: 'FRT', right: true }, { label: 'MRT', right: true }, { label: 'AHT', right: true }, { label: 'CSAT', right: true }],
          rows: aw.map((w) => ({
            cells: [
              { t: `${fmtDate(w.weekStart, { day: 'numeric', month: 'short' })} – ${fmtDate(w.weekEnd, { day: 'numeric', month: 'short' })}`, v: w.weekStart },
              n(fmtInt(w.chats), w.chats),
              slaCell('frtSec', w.frtSec),
              slaCell('mrtSec', w.mrtSec),
              slaCell('ahtSec', w.ahtSec),
              n(fmtPct(w.csatRate, 2), pct(w.csatRate)),
            ],
          })),
        },
        mistakes: mistakeTable(`m-${key}`, am, 'QA findings', false),
      }
    }

    out.push({
      id: 'sla',
      title: SECTION_LABEL.sla,
      intro: `Response metrics per agent from the Skill report, ${how}. Green values meet the target, red values miss it. Status: Good = all three targets met, Normal = two, Average = one or none.`,
      findings: fs,
      tiles: [
        {
          label: 'Avg FRT',
          value: fmtDuration(t.frtSec),
          deltas: [delta(secDiff(t.frtSec, pt.frtSec), 'sec', prevLabel, true)],
          note: `${target('frtSec')} · ${comp.frtSec.met}/${comp.frtSec.measured} agents meet it`,
          explain: DEF.frt,
        },
        {
          label: 'Avg MRT',
          value: fmtDuration(t.mrtSec),
          deltas: [delta(secDiff(t.mrtSec, pt.mrtSec), 'sec', prevLabel, true)],
          note: `${target('mrtSec')} · ${comp.mrtSec.met}/${comp.mrtSec.measured} agents meet it`,
          explain: DEF.mrt,
        },
        {
          label: 'Avg AHT',
          value: fmtDuration(t.ahtSec),
          deltas: [delta(secDiff(t.ahtSec, pt.ahtSec), 'sec', prevLabel, true)],
          note: `${target('ahtSec')} · ${comp.ahtSec.met}/${comp.ahtSec.measured} agents meet it`,
          explain: DEF.aht,
        },
        { label: 'CSAT (rating rate)', value: fmtPct(t.csatRate, 2), deltas: [delta(ptsChange(t.csatRate, pt.csatRate), 'pts', prevLabel)], note: `${list.length} agents`, explain: DEF.csat },
      ],
      trend: slaTrend(data, kind === 'daily' ? { from: addDays(range.from, -13), to: range.from } : range),
      tables: [
        {
          id: 'agents',
          title: 'Agents',
          search: 'Search agent or PSD ID',
          empty: 'No agents with chats in this period.',
          cols: [
            { label: 'PSD ID' },
            { label: 'Agent' },
            { label: 'Team' },
            { label: 'Chats', right: true },
            { label: 'FRT', right: true },
            { label: 'MRT', right: true },
            { label: 'AHT', right: true },
            { label: 'CSAT', right: true },
            { label: 'Status' },
          ],
          rows: list.map((a) => {
            const s = statusCell(slaStatus(a))
            return {
              agent: `${a.team}|${a.agentId}`,
              cells: [
                txt(a.agentId, 'mono'),
                txt(a.agentName, 'strong'),
                txt(a.team),
                n(fmtInt(a.chats), a.chats),
                slaCell('frtSec', a.frtSec),
                slaCell('mrtSec', a.mrtSec),
                slaCell('ahtSec', a.ahtSec),
                n(fmtPct(a.csatRate, 2), pct(a.csatRate)),
                { t: s.t, v: s.t, c: s.c },
              ],
            }
          }),
        },
      ],
    })
    if (list.length)
      findings.push(
        `SLA: ${counts.good} of ${list.length} agents meet all three targets (FRT ${fmtTarget(SLA_TARGETS.frtSec)}, MRT ${fmtTarget(SLA_TARGETS.mrtSec)}, AHT ${fmtTarget(SLA_TARGETS.ahtSec)}).`,
      )
  }

  // ---------------- QA
  if (has('qa')) {
    const m = mistakesInRange(data.mistakes, range).sort((a, b) => b.date.localeCompare(a.date))
    const pm = mistakesInRange(data.mistakes, prev)
    const types = [...countBy(m, (r) => r.type).entries()].sort((a, b) => b[1] - a[1])
    const byAgent = [...countBy(m, (r) => r.agentName).entries()].sort((a, b) => b[1] - a[1])
    const skillAgents = summariseAgents(slaRowsForRange(data.agentWeekly, data.agentDaily, range))
    const fs: string[] = []
    if (m.length) {
      fs.push(
        `${m.length} findings${moved(pctChange(m.length, pm.length), 'pct') ? `, ${moved(pctChange(m.length, pm.length), 'pct')} vs ${prevNoun}` : ''}. Most common: ${types[0][0]} (${types[0][1]}).`,
      )
      if (byAgent[0][1] > 1) fs.push(`${byAgent[0][0]} has the most findings (${byAgent[0][1]}).`)
    } else fs.push('No QA findings were logged in this period.')
    findings.push(m.length ? `QA: ${m.length} findings, most often ${types[0][0]}.` : 'QA: no findings logged.')

    // Agents that appear only in the Mistake report still get a detail panel with their findings.
    for (const [name] of byAgent) {
      const first = m.find((r) => r.agentName === name)
      const match = matchAgent(skillAgents, name, first?.team, first?.agentId)
      const key = match ? `${match.team}|${match.agentId}` : `qa|${name}`
      if (!agents[key]) {
        const am = m.filter((r) => (match ? matchAgent(skillAgents, r.agentName, r.team, r.agentId) === match : r.agentName === name))
        agents[key] = {
          key,
          id: match?.agentId ?? '–',
          name: match?.agentName ?? name,
          team: match?.team ?? am[0]?.team ?? '',
          status: match ? statusCell(slaStatus(match)) : { t: '', c: '' },
          tiles: [{ label: 'QA findings', value: String(am.length), deltas: [], note: 'In this period' }],
          weeks: { id: `w-${key}`, cols: [], rows: [] },
          mistakes: mistakeTable(`m-${key}`, am, 'QA findings', false),
        }
      }
    }
    const agentKey = (name: string, team?: string, id?: string | null) => {
      const match = matchAgent(skillAgents, name, team, id)
      return match ? `${match.team}|${match.agentId}` : `qa|${name}`
    }
    const log = mistakeTable('findings', m, 'Findings log', true)
    log.rows.forEach((r, i) => (r.agent = agentKey(m[i].agentName, m[i].team, m[i].agentId)))
    out.push({
      id: 'qa',
      title: SECTION_LABEL.qa,
      intro: 'Findings logged in the Mistake report by the QA team, with the type of mistake and a remark. Fewer is better.',
      findings: fs,
      tiles: [
        { label: 'QA mistakes', value: fmtInt(m.length), deltas: [delta(pctChange(m.length, pm.length), 'pct', prevLabel, true)], explain: DEF.qa },
        { label: 'Most common type', value: types[0]?.[0] ?? 'N/A', deltas: [], note: types[0] ? `${types[0][1]} of ${m.length} findings` : undefined },
        { label: 'Most findings (agent)', value: byAgent[0]?.[0] ?? 'N/A', deltas: [], note: byAgent[0] ? `${byAgent[0][1]} findings` : undefined },
      ],
      tables: [
        {
          id: 'qa-types',
          title: 'By type',
          cols: [{ label: 'Type' }, { label: 'Findings', right: true }, { label: 'Share', right: true }],
          rows: types.map(([k, c]) => ({ cells: [txt(k, 'strong'), n(String(c), c), n(fmtPct(c / m.length, 0), c / m.length)] })),
        },
        {
          id: 'qa-agents',
          title: 'By agent',
          cols: [{ label: 'Agent' }, { label: 'Findings', right: true }],
          rows: byAgent.map(([k, c]) => ({ agent: agentKey(k), cells: [txt(k, 'strong'), n(String(c), c)] })),
        },
        log,
      ],
    })
  }

  // ---------------- peaks
  if (has('peaks')) {
    const pts = byDate(cur, eachDay(range)).filter((p) => p.total !== null)
    const max = pts.reduce<(typeof pts)[number] | null>((a, p) => (!a || (p.total ?? 0) > (a.total ?? 0) ? p : a), null)
    const min = pts.reduce<(typeof pts)[number] | null>((a, p) => (!a || (p.total ?? 0) < (a.total ?? 0) ? p : a), null)
    const prof = weekdayProfile(byDate(cur, eachDay(range)))
    const avg = v.avgDaily
    const ranked = prof.filter((w) => w.avgTotal !== null).sort((a, b) => (b.avgTotal ?? 0) - (a.avgTotal ?? 0))
    const fs: string[] = []
    if (max && min)
      fs.push(
        `Busiest day: ${fmtDate(max.date, { weekday: 'long', day: 'numeric', month: 'short' })} with ${fmtInt(max.total)} chats; quietest: ${fmtDate(min.date, { weekday: 'long', day: 'numeric', month: 'short' })} with ${fmtInt(min.total)}.`,
      )
    if (ranked.length > 1 && avg)
      fs.push(
        `On average ${WEEKDAYS[ranked[0].weekday]} is the busiest weekday (${fmtInt(ranked[0].avgTotal)}, ${Math.round((((ranked[0].avgTotal ?? 0) - avg) / avg) * 100)}% above the daily average) and ${WEEKDAYS[ranked[ranked.length - 1].weekday]} the quietest.`,
      )
    out.push({
      id: 'peaks',
      title: SECTION_LABEL.peaks,
      intro: 'Busiest and quietest days and the average volume per weekday, to help plan staffing. Days without data are left out of the averages.',
      findings: fs,
      tiles: [
        { label: 'Busiest day', value: fmtInt(max?.total ?? null), deltas: [], note: max ? fmtDate(max.date, { weekday: 'short', day: 'numeric', month: 'short' }) : undefined },
        { label: 'Quietest day', value: fmtInt(min?.total ?? null), deltas: [], note: min ? fmtDate(min.date, { weekday: 'short', day: 'numeric', month: 'short' }) : undefined },
        { label: 'Avg per day', value: fmtInt(avg), deltas: [], note: `${v.daysWithData} days with data` },
      ],
      tables: [
        {
          id: 'weekdays',
          title: 'Average by weekday',
          cols: [{ label: 'Weekday' }, { label: 'Days', right: true }, { label: 'Avg conversations', right: true }, { label: 'vs daily average', right: true }],
          rows: prof.map((w) => {
            const d = w.avgTotal !== null && avg ? (w.avgTotal - avg) / avg : null
            return {
              cells: [
                { t: WEEKDAYS[w.weekday], v: w.weekday },
                n(String(w.days), w.days),
                n(fmtInt(w.avgTotal), w.avgTotal, 'strong'),
                n(d === null ? '–' : `${d >= 0 ? '+' : '−'}${Math.abs(d * 100).toFixed(0)}%`, d),
              ],
            }
          }),
        },
      ],
    })
    if (max) findings.push(`Busiest day: ${fmtDate(max.date, { weekday: 'short', day: 'numeric', month: 'short' })} (${fmtInt(max.total)} chats).`)
  }

  return { summary, findings, sections: out, agents }
}

function mistakeTable(id: string, rows: Dataset['mistakes'], title: string, search: boolean): TableM {
  return {
    id,
    title,
    search: search ? 'Search agent, type or remark' : undefined,
    empty: 'No findings.',
    cols: [{ label: 'Date' }, { label: 'Agent' }, { label: 'Type' }, { label: 'Remark' }, { label: 'Logged by' }, { label: 'Chat' }],
    rows: rows.map((r) => ({
      cells: [
        { t: fmtDate(r.date, { day: 'numeric', month: 'short' }), v: r.date },
        txt(r.agentName, 'strong'),
        txt(String(r.type)),
        { t: r.remark ?? '–', v: r.remark ?? '', c: 'wrap' },
        txt(r.pic ?? '–'),
        r.chatRef && /^https?:\/\//i.test(r.chatRef) ? { t: 'Open', v: '', href: r.chatRef } : txt('–', 'muted'),
      ],
    })),
  }
}
