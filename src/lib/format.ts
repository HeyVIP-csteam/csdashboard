/** Display formatting. Every formatter renders null as "N/A" — never as 0. */

export const NA = 'N/A'

export function fmtInt(v: number | null | undefined): string {
  return v === null || v === undefined || Number.isNaN(v) ? NA : Math.round(v).toLocaleString('en-US')
}

export function fmtCompact(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return NA
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(v)
}

export function fmtPct(v: number | null | undefined, digits = 1): string {
  return v === null || v === undefined || Number.isNaN(v) ? NA : `${(v * 100).toFixed(digits)}%`
}

export function fmtDuration(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || Number.isNaN(sec)) return NA
  const s = Math.round(sec)
  const m = Math.floor(s / 60)
  return m > 0 ? `${m}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`
}

export function fmtDate(date: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)))
}

export function fmtDateShort(date: string): string {
  return fmtDate(date, { day: 'numeric', month: 'short' })
}

export function fmtMonth(month: string, style: 'short' | 'long' = 'short'): string {
  const [y, m] = month.split('-').map(Number)
  // en-US gives three-letter short months ("Sep", not "Sept"), so every month label is the same width.
  return new Intl.DateTimeFormat('en-US', { month: style, year: style === 'long' ? 'numeric' : undefined, timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 1)))
}

/** Month label with * when the month is still in progress (latest data before month end). */
export function fmtMonthProgress(month: string, latestDate: string): string {
  const [y, m] = month.split('-').map(Number)
  const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
  return latestDate.slice(0, 7) === month && latestDate < end ? `${fmtMonth(month)}*` : fmtMonth(month)
}

export function fmtTimestamp(iso: string | null): string {
  if (!iso) return NA
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Taipei' }).format(new Date(iso)) + ' GMT+8'
}

/** Compact target text: 60 → "60s", 120 → "2m", 150 → "2m 30s". */
export function fmtTarget(sec: number): string {
  if (sec < 120 && sec % 60 !== 0) return `${sec}s`
  if (sec === 60) return '60s'
  return sec % 60 === 0 ? `${sec / 60}m` : fmtDuration(sec)
}
