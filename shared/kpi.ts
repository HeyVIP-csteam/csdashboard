/**
 * Centralised KPI formulas. Every metric shown anywhere in the dashboard or
 * in an exported report is computed here, so there is exactly one definition
 * of each number. Formulas are documented in docs/KPI_FORMULAS.md.
 *
 * Rules applied everywhere:
 *  - null means "no data recorded" and is never treated as 0.
 *  - A metric that cannot be computed returns null (rendered as N/A).
 *  - Averages over weeks are weighted by chat volume, and weeks with no chats
 *    are excluded. (The source sheets average weeks equally and count empty
 *    weeks as 0, which understates FRT/MRT/AHT for part-month agents.)
 */
import type { AgentDaily, AgentWeekly, Brand, DailyVolume, QaMistake } from './types'
import { type DateRange, inRange, monthOf, weekdayIndex } from './dates'

export function sumNullable(values: (number | null | undefined)[]): number | null {
  let total = 0
  let any = false
  for (const v of values) {
    if (v === null || v === undefined || Number.isNaN(v)) continue
    total += v
    any = true
  }
  return any ? total : null
}

/** Total conversations = agent-assigned + bot-only. Null when neither is recorded. */
export function totalChats(row: Pick<DailyVolume, 'agent' | 'bot'>): number | null {
  return sumNullable([row.agent, row.bot])
}

/**
 * Containment target: share of conversations the bot should resolve without an
 * agent. Months at or above it are "Good", below it "Low".
 */
/** Targets in force. Defaults until the workspace settings load; applyTargets() updates them. */
export const TARGETS = { containment: 0.5 }
/** @deprecated read TARGETS.containment so a changed setting applies */
export const CONTAINMENT_TARGET = 0.5

export type ContainmentStatus = 'good' | 'low'
export function containmentStatus(rate: number | null): ContainmentStatus | null {
  return rate === null ? null : rate >= TARGETS.containment ? 'good' : 'low'
}

/** Containment (automation) rate = bot-only ÷ (bot-only + agent-assigned). */
export function automationRate(bot: number | null, agent: number | null): number | null {
  if (bot === null || agent === null) return null
  const total = bot + agent
  return total > 0 ? bot / total : null
}

/** Percentage change between periods. Null when there is no comparable prior value. */
export function pctChange(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null
  return (current - previous) / previous
}

/** Change in percentage points (for rates). */
export function ptsChange(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null) return null
  return (current - previous) * 100
}

/**
 * Volume-weighted average: Σ(value × weight) ÷ Σ(weight), over rows that have
 * both a value and a positive weight.
 */
export function weightedAverage<T>(rows: T[], value: (r: T) => number | null, weight: (r: T) => number | null): number | null {
  let num = 0
  let den = 0
  for (const r of rows) {
    const v = value(r)
    const w = weight(r)
    if (v === null || w === null || w <= 0) continue
    num += v * w
    den += w
  }
  return den > 0 ? num / den : null
}

// ---------------------------------------------------------------- daily volume

export interface VolumeTotals {
  agent: number | null
  bot: number | null
  total: number | null
  automationRate: number | null
  daysWithData: number
  avgDaily: number | null
}

export function volumeTotals(rows: DailyVolume[]): VolumeTotals {
  const agent = sumNullable(rows.map((r) => r.agent))
  const bot = sumNullable(rows.map((r) => r.bot))
  const total = sumNullable([agent, bot])
  const days = new Set(rows.filter((r) => totalChats(r) !== null).map((r) => r.date)).size
  return {
    agent,
    bot,
    total,
    automationRate: automationRate(bot, agent),
    daysWithData: days,
    avgDaily: total !== null && days > 0 ? total / days : null,
  }
}

export function filterDaily(rows: DailyVolume[], range: DateRange, brands?: Brand[]): DailyVolume[] {
  return rows.filter((r) => inRange(r.date, range) && (!brands || brands.length === 0 || brands.includes(r.brand)))
}

export interface DayPoint {
  date: string
  agent: number | null
  bot: number | null
  total: number | null
  automationRate: number | null
}

/** One point per date (all brands combined). Dates with no recorded data are kept with nulls. */
export function byDate(rows: DailyVolume[], dates: string[]): DayPoint[] {
  const map = new Map<string, DailyVolume[]>()
  for (const r of rows) {
    const list = map.get(r.date)
    if (list) list.push(r)
    else map.set(r.date, [r])
  }
  return dates.map((date) => {
    const list = map.get(date) ?? []
    const t = volumeTotals(list)
    return { date, agent: t.agent, bot: t.bot, total: t.total, automationRate: t.automationRate }
  })
}

export function byMonth(rows: DailyVolume[]): (VolumeTotals & { month: string })[] {
  const map = new Map<string, DailyVolume[]>()
  for (const r of rows) {
    const m = monthOf(r.date)
    const list = map.get(m)
    if (list) list.push(r)
    else map.set(m, [r])
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, list]) => ({ month, ...volumeTotals(list) }))
}

/** Monthly averages per day with data — lets a partial month compare fairly with full months. */
export function monthlyDailyAverage(rows: DailyVolume[]): { month: string; agent: number | null; bot: number | null; total: number | null; days: number }[] {
  return byMonth(rows).map((m) => {
    const per = (v: number | null) => (v !== null && m.daysWithData > 0 ? Math.round(v / m.daysWithData) : null)
    return { month: m.month, agent: per(m.agent), bot: per(m.bot), total: per(m.total), days: m.daysWithData }
  })
}

export function byBrand(rows: DailyVolume[], brands: readonly Brand[]): (VolumeTotals & { brand: Brand })[] {
  return brands.map((brand) => ({ brand, ...volumeTotals(rows.filter((r) => r.brand === brand)) }))
}

export interface WeekdayStat {
  weekday: number
  days: number
  avgTotal: number | null
}

/** Average total conversations per weekday, over days that have data. */
export function weekdayProfile(points: DayPoint[]): WeekdayStat[] {
  return Array.from({ length: 7 }, (_, weekday) => {
    const vals = points.filter((p) => weekdayIndex(p.date) === weekday && p.total !== null).map((p) => p.total as number)
    return { weekday, days: vals.length, avgTotal: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null }
  })
}

// ---------------------------------------------------------------- agents

/**
 * Weeks that belong to a date range: weeks lying fully inside it. If the range
 * is shorter than a reporting week (e.g. a single day), fall back to weeks that
 * overlap it, so a daily view still shows that week's agent figures.
 */
export function weeksForRange(rows: AgentWeekly[], range: DateRange): AgentWeekly[] {
  const inside = rows.filter((r) => r.weekStart >= range.from && r.weekEnd <= range.to)
  if (inside.length) return inside
  return rows.filter((r) => r.weekStart <= range.to && r.weekEnd >= range.from)
}

/**
 * Rows for SLA figures of a date range, using exact days where the sheet has them.
 * Years kept as daily rows (2027 DAILY SKILL REPORT) count only the days inside the range, each as
 * its own row weighted by its chats; years kept by week (2026) use weeksForRange as before.
 */
export function slaRowsForRange(weekly: AgentWeekly[], daily: AgentDaily[] | undefined, range: DateRange): AgentWeekly[] {
  const days = daily ?? []
  const dailyYears = new Set(days.map((d) => d.date.slice(0, 4)))
  const weeks = weeksForRange(
    weekly.filter((w) => !dailyYears.has(w.weekStart.slice(0, 4))),
    range,
  )
  const inRange = days
    .filter((d) => d.date >= range.from && d.date <= range.to)
    .map((d) => ({
      month: d.date.slice(0, 7),
      weekIndex: 0,
      weekStart: d.date,
      weekEnd: d.date,
      agentId: d.agentId,
      agentName: d.agentName,
      team: d.team,
      chats: d.chats,
      frtSec: d.frtSec,
      mrtSec: d.mrtSec,
      ahtSec: d.ahtSec,
      csatRate: d.csatRate,
    }))
  return [...weeks, ...inRange]
}

export interface AgentSummary {
  agentId: string
  agentName: string
  team: string
  chats: number | null
  frtSec: number | null
  mrtSec: number | null
  ahtSec: number | null
  csatRate: number | null
  weeksActive: number
}

export function summariseAgents(rows: AgentWeekly[]): AgentSummary[] {
  const map = new Map<string, AgentWeekly[]>()
  for (const r of rows) {
    const key = `${r.team}|${r.agentId}`
    const list = map.get(key)
    if (list) list.push(r)
    else map.set(key, [r])
  }
  return [...map.values()].map((list) => teamSummary(list, list[0]))
}

/** SLA targets per agent (seconds). FRT ≤ 60s, MRT ≤ 2m, AHT ≤ 6m. */
export type SlaMetric = 'frtSec' | 'mrtSec' | 'ahtSec'
export const SLA_TARGETS: Record<SlaMetric, number> = { frtSec: 60, mrtSec: 120, ahtSec: 360 }

/** Applies the workspace settings to every KPI calculation. */
export function applyTargets(s: { slaTargets: Record<SlaMetric, number>; containmentTarget: number }) {
  Object.assign(SLA_TARGETS, s.slaTargets)
  TARGETS.containment = s.containmentTarget
}

export function meetsSla(metric: SlaMetric, value: number | null): boolean | null {
  return value === null ? null : value <= SLA_TARGETS[metric]
}

/**
 * Agent SLA status from how many of the three SLAs are met:
 * 3 → good, 2 → normal, 0–1 → average. Null when the agent has no measured values.
 */
export type SlaStatus = 'good' | 'normal' | 'average'
export function slaStatus(a: Pick<AgentSummary, 'frtSec' | 'mrtSec' | 'ahtSec'>): SlaStatus | null {
  const checks = (['frtSec', 'mrtSec', 'ahtSec'] as const).map((m) => meetsSla(m, a[m])).filter((v): v is boolean => v !== null)
  if (checks.length === 0) return null
  const met = checks.filter(Boolean).length
  return met === 3 ? 'good' : met === 2 ? 'normal' : 'average'
}

/** Share of agents (with a measured value) meeting each SLA. */
export function slaCompliance(agents: AgentSummary[]): Record<SlaMetric, { met: number; measured: number; rate: number | null }> {
  const out = {} as Record<SlaMetric, { met: number; measured: number; rate: number | null }>
  for (const m of ['frtSec', 'mrtSec', 'ahtSec'] as const) {
    const measured = agents.filter((a) => a[m] !== null)
    const met = measured.filter((a) => meetsSla(m, a[m])).length
    out[m] = { met, measured: measured.length, rate: measured.length ? met / measured.length : null }
  }
  return out
}

export function teamSummary(rows: AgentWeekly[], who?: Pick<AgentWeekly, 'agentId' | 'agentName' | 'team'>): AgentSummary {
  const chats = (r: AgentWeekly) => r.chats
  return {
    agentId: who?.agentId ?? 'ALL',
    agentName: who?.agentName ?? 'Team',
    team: who?.team ?? 'All',
    chats: sumNullable(rows.map((r) => r.chats)),
    frtSec: weightedAverage(rows, (r) => r.frtSec, chats),
    mrtSec: weightedAverage(rows, (r) => r.mrtSec, chats),
    ahtSec: weightedAverage(rows, (r) => r.ahtSec, chats),
    csatRate: weightedAverage(rows, (r) => r.csatRate, chats),
    weeksActive: rows.filter((r) => (r.chats ?? 0) > 0).length,
  }
}

// ---------------------------------------------------------------- QA

export function countBy<T, K extends string>(rows: T[], key: (r: T) => K): Map<K, number> {
  const m = new Map<K, number>()
  for (const r of rows) m.set(key(r), (m.get(key(r)) ?? 0) + 1)
  return m
}

export function mistakesInRange(rows: QaMistake[], range: DateRange): QaMistake[] {
  return rows.filter((r) => inRange(r.date, range))
}
