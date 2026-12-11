/**
 * Parsers for the three INR sheet layouts. Input is one month tab as returned by
 * the Sheets API (values.batchGet, UNFORMATTED_VALUE, dates as serial numbers):
 * an array of rows, each an array of cells. Columns are located by their header
 * text, not fixed positions, so a moved column does not break the sync.
 *
 * Rules shared by all three:
 *  - an empty cell is "no data" (null), never zero
 *  - values that look wrong are fixed only when the fix is unambiguous, and every
 *    fix is reported as a warning so the sheet can be corrected at the source
 */
import { BRANDS, MISTAKE_TYPES, type AgentWeekly, type DailyVolume, type MistakeType, type QaMistake, type Team as AgentTeam } from './types'

export type Cell = string | number | boolean | null | undefined
export type Rows = Cell[][]

export interface ParseResult<T> {
  rows: T[]
  warnings: string[]
}

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

const pad = (n: number) => String(n).padStart(2, '0')
const isoDate = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()
const text = (v: Cell) => (v === null || v === undefined ? '' : String(v).trim())
const norm = (v: Cell) => text(v).toLowerCase().replace(/\s+/g, ' ')

/** A number, or null for blank, "-" and text that is not a number. Accepts "1,234" and "2.5%". */
export function num(v: Cell): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  const s = text(v).replace(/,/g, '')
  if (!s || s === '-') return null
  const pct = s.endsWith('%')
  const n = Number(pct ? s.slice(0, -1) : s)
  if (!Number.isFinite(n)) return null
  return pct ? n / 100 : n
}

/** Seconds from "1m 17s", "2h 3m", "0:01:17", "01:17", or a plain number of seconds. */
export function duration(v: Cell): number | null {
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v < 0) return null
    return v > 0 && v < 1 ? Math.round(v * 86400) : v // a time-formatted cell arrives as a fraction of a day
  }
  const s = text(v).toLowerCase()
  if (!s || s === '-') return null
  const hms = s.match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})$/)
  if (hms) return Number(hms[1] ?? 0) * 3600 + Number(hms[2]) * 60 + Number(hms[3])
  const parts = s.match(/^(?:(\d+(?:\.\d+)?)\s*h)?\s*(?:(\d+(?:\.\d+)?)\s*m)?\s*(?:(\d+(?:\.\d+)?)\s*s)?$/)
  if (parts && (parts[1] || parts[2] || parts[3])) return Math.round(Number(parts[1] ?? 0) * 3600 + Number(parts[2] ?? 0) * 60 + Number(parts[3] ?? 0))
  const n = num(s)
  return n === null || n < 0 ? null : n
}

/** A calendar date from a sheet serial number or a "YYYY-MM-DD" / "DD/MM/YYYY" string. */
export function sheetDate(v: Cell): { y: number; m: number; d: number } | null {
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000)
    return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() }
  }
  const s = text(v)
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return { y: +m[1], m: +m[2], d: +m[3] }
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if (m) return { y: +m[3], m: +m[2], d: +m[1] }
  return null
}

/** Month number (1–12) for a tab title such as "Nov" or " November ". */
export function monthOfTab(title: string): number | null {
  const t = title.trim().slice(0, 3).toLowerCase()
  const i = MONTHS.findIndex((m) => m.toLowerCase() === t)
  return i < 0 || title.trim().length > 9 ? null : i + 1
}

// ------------------------------------------------------------------ chat report

/**
 * "INR Weekly & monthly chat report": one row per day ("Day -1" … "Day -31"),
 * a block of brand columns for chats assigned to an agent, then a second block
 * for chats handled only by the bot.
 */
export function parseChatTab(rows: Rows, year: number, month: number): ParseResult<DailyVolume> {
  const warnings: string[] = []
  const label = MONTHS[month - 1]
  const h = rows.findIndex((r) => r.filter((c) => norm(c) === 'cx').length >= 2)
  if (h < 0) return { rows: [], warnings: [`${label}: brand header row (CX, MP, BJ, BV, Welcome) not found`] }
  const header = rows[h].map(norm)
  const cols = BRANDS.map((b) => {
    const key = b.toLowerCase()
    const first = header.indexOf(key)
    const second = header.indexOf(key, first + 1)
    return { brand: b, agent: first, bot: second }
  })
  const missing = cols.filter((c) => c.agent < 0 || c.bot < 0).map((c) => c.brand)
  if (missing.length) warnings.push(`${label}: columns missing for ${missing.join(', ')}`)

  const out: DailyVolume[] = []
  const last = daysIn(year, month)
  for (const r of rows.slice(h + 1)) {
    const m = text(r[0]).match(/^day\s*-?\s*(\d{1,2})$/i)
    if (!m) continue
    const day = Number(m[1])
    if (day < 1 || day > last) continue
    const vals = cols.map((c) => ({ brand: c.brand, agent: c.agent < 0 ? null : num(r[c.agent]), bot: c.bot < 0 ? null : num(r[c.bot]) }))
    // A day where every cell is 0 is a formula placeholder for a day not yet reported.
    if (vals.every((v) => (v.agent ?? 0) === 0 && (v.bot ?? 0) === 0)) continue
    for (const v of vals) {
      if (v.agent === null && v.bot === null) continue
      if ((v.agent ?? 0) < 0 || (v.bot ?? 0) < 0) {
        warnings.push(`${label} day ${day} ${v.brand}: negative value ignored`)
        continue
      }
      out.push({ date: isoDate(year, month, day), brand: v.brand, agent: v.agent, bot: v.bot })
    }
  }
  return { rows: out, warnings }
}

// ------------------------------------------------------------------ skill report

const SKILL_FIELDS = { chats: 'total chat', frt: 'frt', mrt: 'mrt', aht: 'aht', csat: 'csat' } as const

/**
 * "CX INR Skill report": row 1 holds week headers ("Week-1 (1-7)"), row 2 the
 * column names (Total Chat, FRT, MRT, AHT, CSAT) under each week, then one row
 * per agent until the first blank row. Blocks further down the tab (monthly
 * summary, helper conversions) are ignored: monthly figures are computed from
 * the weekly rows, weighted by chats.
 */
export function parseSkillTab(rows: Rows, year: number, month: number, team: AgentTeam): ParseResult<AgentWeekly> {
  const warnings: string[] = []
  const label = MONTHS[month - 1]
  const h = rows.findIndex((r) => r.some((c) => /^week\s*-?\s*\d/i.test(text(c))))
  if (h < 0 || !rows[h + 1]) return { rows: [], warnings: [`${label}: week header row not found`] }
  const top = rows[h]
  const names = rows[h + 1].map(norm)
  const last = daysIn(year, month)

  type Week = { index: number; col: number; start?: number; end?: number; fields: Partial<Record<keyof typeof SKILL_FIELDS, number>> }
  const weeks: Week[] = []
  top.forEach((c, col) => {
    const m = text(c).match(/^week\s*-?\s*(\d)\s*(?:\(\s*(\d{1,2})\s*-\s*(\d{1,2})\s*\))?/i)
    if (m) weeks.push({ index: Number(m[1]), col, start: m[2] ? Number(m[2]) : undefined, end: m[3] ? Number(m[3]) : undefined, fields: {} })
  })
  weeks.forEach((w, i) => {
    const stop = weeks[i + 1]?.col ?? names.length
    for (const [k, name] of Object.entries(SKILL_FIELDS) as [keyof typeof SKILL_FIELDS, string][]) {
      const at = names.indexOf(name, w.col)
      if (at >= 0 && at < stop) w.fields[k] = at
    }
    // Weeks without a date range in the header continue from the previous week.
    if (w.start === undefined) w.start = i === 0 ? 1 : (weeks[i - 1].end ?? 0) + 1
    if (w.end === undefined) w.end = i === weeks.length - 1 ? last : Math.min(last, w.start + 6)
    w.end = Math.min(w.end, last)
  })

  const out: AgentWeekly[] = []
  let csatFixed = 0
  for (const r of rows.slice(h + 2)) {
    const id = text(r[0])
    if (!id) break
    if (/^(monthly|weekly)$/i.test(id)) break
    const name = text(r[1])
    for (const w of weeks) {
      const chats = w.fields.chats === undefined ? null : num(r[w.fields.chats])
      if (!chats) continue // no chats that week: nothing to measure
      const get = (k: 'frt' | 'mrt' | 'aht') => (w.fields[k] === undefined ? null : duration(r[w.fields[k]!]))
      let csat = w.fields.csat === undefined ? null : num(r[w.fields.csat])
      if (csat !== null && csat > 1 && csat <= 100) {
        csat = csat / 100 // entered as a percentage (2.6 instead of 0.026)
        csatFixed++
      } else if (csat !== null && (csat < 0 || csat > 1)) csat = null
      out.push({
        month: `${year}-${pad(month)}`,
        weekIndex: w.index,
        weekStart: isoDate(year, month, w.start!),
        weekEnd: isoDate(year, month, w.end!),
        agentId: id,
        agentName: name || id,
        team,
        chats,
        frtSec: get('frt'),
        mrtSec: get('mrt'),
        ahtSec: get('aht'),
        csatRate: csat,
      })
    }
  }
  if (csatFixed) warnings.push(`${label}: ${csatFixed} CSAT value(s) entered as a percentage were divided by 100`)
  return { rows: out, warnings }
}

// ------------------------------------------------------------------ mistake report

const TYPE_LOOKUP = new Map(MISTAKE_TYPES.map((t) => [t.toLowerCase().replace(/\s+/g, ' '), t]))

/**
 * "CX INR Mistake report": a header row (Date, CS Name, Subject, Chat ID, …,
 * Detailed Remark, PIC) and one row per finding. The summary table to the right
 * has no CS Name and is skipped.
 */
export function parseMistakeTab(rows: Rows, year: number, month: number, team: AgentTeam, sourceId: string): ParseResult<QaMistake> {
  const warnings: string[] = []
  const label = MONTHS[month - 1]
  const h = rows.findIndex((r) => r.some((c) => norm(c) === 'date') && r.some((c) => norm(c) === 'cs name'))
  if (h < 0) return { rows: [], warnings: [`${label}: header row (Date, CS Name) not found`] }
  const hd = rows[h].map(norm)
  const col = (pred: (s: string) => boolean) => hd.findIndex(pred)
  const c = {
    date: col((s) => s === 'date'),
    name: col((s) => s === 'cs name'),
    subject: col((s) => s.startsWith('subject')),
    chat: col((s) => s.startsWith('chat id')),
    remark: col((s) => s.startsWith('detailed remark') || s === 'remark'),
    pic: col((s) => s === 'pic'),
  }

  const out: QaMistake[] = []
  let yearFixed = 0
  let unknownType = 0
  let noDate = 0
  rows.slice(h + 1).forEach((r, i) => {
    const name = text(r[c.name])
    if (!name) return
    const d = sheetDate(r[c.date])
    if (!d) {
      noDate++
      return
    }
    if (d.y !== year) yearFixed++
    const day = Math.min(d.d, daysIn(year, d.m))
    const rawType = c.subject < 0 ? '' : text(r[c.subject])
    const type = TYPE_LOOKUP.get(rawType.toLowerCase().replace(/\s+/g, ' ')) as MistakeType | undefined
    if (!type) unknownType++
    out.push({
      id: `${sourceId}:${label}:${h + 2 + i}`,
      date: isoDate(year, d.m, day),
      agentName: name,
      agentId: null,
      type: type ?? (rawType || 'Unspecified'),
      chatRef: c.chat < 0 ? null : text(r[c.chat]) || null,
      remark: c.remark < 0 ? null : text(r[c.remark]).slice(0, 400) || null,
      pic: c.pic < 0 ? null : text(r[c.pic]) || null,
      team,
    })
  })
  if (yearFixed) warnings.push(`${label}: ${yearFixed} date(s) had the wrong year and were read as ${year}`)
  if (noDate) warnings.push(`${label}: ${noDate} row(s) without a valid date were skipped`)
  if (unknownType) warnings.push(`${label}: ${unknownType} row(s) with a subject outside the mistake list`)
  return { rows: out, warnings }
}
