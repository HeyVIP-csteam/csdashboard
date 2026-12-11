/**
 * Date helpers. All dates are calendar dates (YYYY-MM-DD) in the reporting
 * timezone, GMT+8. We never convert them through the viewer's local timezone,
 * so a viewer in another country sees the same days as the team.
 */

export const REPORTING_TZ = 'Asia/Taipei' // fixed UTC+08:00, no daylight saving
export const REPORTING_TZ_LABEL = 'GMT+8'

export interface DateRange {
  from: string // inclusive, YYYY-MM-DD
  to: string // inclusive, YYYY-MM-DD
}

const DAY_MS = 86_400_000

export function toUTC(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

export function fromUTC(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

export function addDays(date: string, days: number): string {
  return fromUTC(toUTC(date) + days * DAY_MS)
}

export function daysBetween(from: string, to: string): number {
  return Math.round((toUTC(to) - toUTC(from)) / DAY_MS)
}

export function eachDay(range: DateRange): string[] {
  const out: string[] = []
  for (let d = range.from; d <= range.to; d = addDays(d, 1)) out.push(d)
  return out
}

/** Same-length period immediately before the given range. */
export function previousPeriod(range: DateRange): DateRange {
  const len = daysBetween(range.from, range.to) + 1
  return { from: addDays(range.from, -len), to: addDays(range.from, -1) }
}

/** 0 = Monday … 6 = Sunday */
export function weekdayIndex(date: string): number {
  return (new Date(toUTC(date)).getUTCDay() + 6) % 7
}

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const

/** Monday of the ISO week containing the date. */
export function weekStartOf(date: string): string {
  return addDays(date, -weekdayIndex(date))
}

export function monthOf(date: string): string {
  return date.slice(0, 7)
}

export function monthStart(month: string): string {
  return `${month}-01`
}

export function monthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return fromUTC(Date.UTC(y, m, 0))
}

/** Today's date in the reporting timezone. */
export function todayInReportingTz(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: REPORTING_TZ }).format(now)
}

export function inRange(date: string, range: DateRange): boolean {
  return date >= range.from && date <= range.to
}
