/**
 * Parsers for the three INR sheet layouts. Input is one month tab as returned by
 * the Sheets API (values.batchGet, UNFORMATTED_VALUE, dates as serial numbers):
 * an array of rows, each an array of cells. Columns are located by their header
 * text, not fixed positions, so a moved column does not break the sync.
 *
 * Rules shared by all three:
 *  - an empty cell is "no data" (null), never zero
 *  - values are read as entered; anything that looks wrong is reported as a data
 *    note so it can be corrected in the sheet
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

/**
 * One spelling for a PSD-ID: upper case, no spaces, a dash between letters and digits.
 * "AB 12345", "ab-12345" and "XY - 0001" become "AB-12345" and "XY-0001"; anything else is kept, trimmed.
 */
export function normId(v: Cell): string {
  const s = text(v).toUpperCase().replace(/\s+/g, '')
  const m = s.match(/^([A-Z]+)-?(\d+)$/)
  return m ? `${m[1]}-${m[2]}` : s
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
  let csatAbove = 0
  for (const r of rows.slice(h + 2)) {
    const raw = text(r[0])
    if (!raw) break
    if (/^(monthly|weekly)$/i.test(raw)) break
    const id = normId(raw)
    const name = text(r[1])
    for (const w of weeks) {
      const chats = w.fields.chats === undefined ? null : num(r[w.fields.chats])
      if (!chats) continue // no chats that week: nothing to measure
      const get = (k: 'frt' | 'mrt' | 'aht') => (w.fields[k] === undefined ? null : duration(r[w.fields[k]!]))
      // Read exactly as entered in the sheet. A rate above 1 (100%) is noted, not changed.
      const csat = w.fields.csat === undefined ? null : num(r[w.fields.csat])
      if (csat !== null && csat > 1) csatAbove++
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
  if (csatAbove) warnings.push(`${label}: ${csatAbove} CSAT value(s) above 100% in the sheet`)
  return { rows: out, warnings }
}

// ------------------------------------------------------------------ daily skill report (2027 layout)

/** Row index of each day block header ("Date", "PSD-ID", …) in a 2027 Daily Skill month tab. */
function dayBlockHeaders(rows: Rows): number[] {
  const out: number[] = []
  rows.forEach((r, i) => {
    if (norm(r[0]) === 'date' && norm(r[1]).startsWith('psd')) out.push(i)
  })
  return out
}

/** A 2027 "DAILY SKILL REPORT" month tab: one block per day with a row per agent. */
export function isDailySkillTab(rows: Rows): boolean {
  return dayBlockHeaders(rows).length >= 2
}

/** "CX" → Internal, "INDIA" → Outsource (the Team column of the Total Summary). */
export function teamFromSheet(v: Cell): AgentTeam | null {
  const t = norm(v)
  if (t === 'cx' || t === 'internal') return 'Internal'
  if (t === 'india' || t === 'outsource') return 'Outsource'
  return null
}

/** "Staff name (Cs Name)", or just one of them when they are the same. */
export function agentDisplayName(staff: Cell, cs: Cell): string {
  const a = text(staff).replace(/\s+/g, ' ')
  const b = text(cs).replace(/\s+/g, ' ')
  if (!a) return b
  if (!b || a.toLowerCase() === b.toLowerCase()) return a
  return `${a} (${b})`
}

export interface DailySkillRow {
  date: string
  agentId: string
  agentName: string
  team: AgentTeam
  chats: number
  frtSec: number | null
  mrtSec: number | null
  ahtSec: number | null
  csatRate: number | null
}

/**
 * "DAILY SKILL REPORT" 2027: rows 4–34 list the agents (PSD-ID, Staff name, Cs Name, Team);
 * below, one block per day ("Date | PSD-ID | STAFF NAME | Cs Name | Team | Total Chat | FRT | MRT |
 * AHT | CSAT …", then one row per agent, then "Day N Total"). FRT / MRT / AHT are seconds and CSAT
 * a share (0.92 = 92%). Days with no chats are left out; nothing is guessed.
 */
export function parseDailySkillTab(rows: Rows, year: number, month: number): ParseResult<DailySkillRow> {
  const warnings: string[] = []
  const label = MONTHS[month - 1]
  const heads = dayBlockHeaders(rows)
  if (!heads.length) return { rows: [], warnings: [`${label}: day blocks (Date, PSD-ID, …) not found`] }

  // Team and names of each agent, from the list at the top (rows 4–34 = the Total Summary).
  const people = new Map<string, { staff: string; cs: string; team: AgentTeam | null }>()
  for (const r of rows.slice(0, heads[0])) {
    const id = normId(r[0])
    if (!/^[A-Z]+-\d+$/.test(id)) continue
    people.set(id, { staff: text(r[1]), cs: text(r[2]), team: teamFromSheet(r[3]) })
  }

  const last = daysIn(year, month)
  const out: DailySkillRow[] = []
  let noTeam = 0
  let csatAbove = 0
  const noId = new Set<string>()
  heads.forEach((h, bi) => {
    const hd = rows[h].map(norm)
    const at = (pred: (s: string) => boolean) => hd.findIndex(pred)
    const c = {
      date: 0,
      id: 1,
      staff: at((s) => s.startsWith('staff')),
      cs: at((s) => s === 'cs name'),
      team: at((s) => s === 'team'),
      chats: at((s) => s === 'total chat'),
      frt: at((s) => s === 'frt'),
      mrt: at((s) => s === 'mrt'),
      aht: at((s) => s === 'aht'),
      csat: at((s) => s === 'csat'),
    }
    const end = heads[bi + 1] ?? rows.length
    for (const r of rows.slice(h + 1, end)) {
      if (/^day\s*\d+\s*total$/i.test(text(r[3])) || /^day\s*\d+\s*total$/i.test(text(r[c.cs]))) break
      const dm = text(r[c.date]).match(/(\d{1,2})\s*$/)
      const cs = c.cs < 0 ? '' : text(r[c.cs])
      const id = normId(r[c.id])
      if (!id && !cs) continue
      const chats = c.chats < 0 ? null : num(r[c.chats])
      if (!chats) continue // no chats that day: nothing to measure
      if (!dm || +dm[1] < 1 || +dm[1] > last) continue
      if (!id) {
        noId.add(cs)
        continue
      }
      const who = people.get(id)
      const team = (c.team < 0 ? null : teamFromSheet(r[c.team])) ?? who?.team ?? null
      if (!team) {
        noTeam++
        continue
      }
      const sec = (k: number) => {
        if (k < 0) return null
        const v = num(r[k])
        return v === null || v <= 0 ? null : v
      }
      const csat = c.csat < 0 ? null : num(r[c.csat])
      if (csat !== null && csat > 1) csatAbove++
      out.push({
        date: isoDate(year, month, +dm[1]),
        agentId: id,
        agentName: agentDisplayName(who?.staff || (c.staff < 0 ? '' : r[c.staff]), who?.cs || cs),
        team,
        chats,
        frtSec: sec(c.frt),
        mrtSec: sec(c.mrt),
        ahtSec: sec(c.aht),
        csatRate: csat,
      })
    }
  })
  if (noId.size) warnings.push(`${label}: ${noId.size} Cs Name(s) not in the Total Summary, so no PSD-ID: ${[...noId].slice(0, 5).join(', ')}`)
  if (noTeam) warnings.push(`${label}: ${noTeam} row(s) without a Team (CX / INDIA) were skipped`)
  if (csatAbove) warnings.push(`${label}: ${csatAbove} CSAT value(s) above 100% in the sheet`)
  return { rows: out, warnings }
}

/**
 * Daily rows → the same weekly rows as the 2026 Skill report (1–7, 8–14, 15–21, 22–end), so every
 * page works the same for both years. Chats are added; FRT / MRT / AHT and CSAT are averaged weighted
 * by chats over the days that have a value.
 */
export function dailyToWeekly(days: DailySkillRow[]): AgentWeekly[] {
  type Acc = { first: DailySkillRow; y: number; m: number; w: number; chats: number; s: Record<string, number>; wt: Record<string, number> }
  const acc = new Map<string, Acc>()
  for (const d of days) {
    const [y, m, day] = d.date.split('-').map(Number)
    const w = day <= 7 ? 1 : day <= 14 ? 2 : day <= 21 ? 3 : 4
    const key = `${d.team}|${d.agentId}|${y}-${m}-${w}`
    let a = acc.get(key)
    if (!a) acc.set(key, (a = { first: d, y, m, w, chats: 0, s: {}, wt: {} }))
    a.chats += d.chats
    for (const f of ['frtSec', 'mrtSec', 'ahtSec', 'csatRate'] as const) {
      const v = d[f]
      if (v === null) continue
      a.s[f] = (a.s[f] ?? 0) + v * d.chats
      a.wt[f] = (a.wt[f] ?? 0) + d.chats
    }
  }
  const avg = (a: Acc, f: string) => (a.wt[f] ? a.s[f] / a.wt[f] : null)
  return [...acc.values()].map((a) => {
    const start = [1, 8, 15, 22][a.w - 1]
    const end = a.w === 4 ? daysIn(a.y, a.m) : start + 6
    return {
      month: `${a.y}-${pad(a.m)}`,
      weekIndex: a.w,
      weekStart: isoDate(a.y, a.m, start),
      weekEnd: isoDate(a.y, a.m, end),
      agentId: a.first.agentId,
      agentName: a.first.agentName,
      team: a.first.team,
      chats: a.chats,
      frtSec: avg(a, 'frtSec'),
      mrtSec: avg(a, 'mrtSec'),
      ahtSec: avg(a, 'ahtSec'),
      csatRate: avg(a, 'csatRate'),
    }
  })
}

/** Mistake report "Dropdown" tab: Employee Name → PSD-ID (columns A and B). */
export function parseDropdown(rows: Rows): Map<string, string> {
  const map = new Map<string, string>()
  for (const r of rows.slice(1)) {
    const id = normId(r[0])
    const name = norm(r[1])
    if (id && name && /^[A-Z]+-\d+$/.test(id) && !map.has(name)) map.set(name, id)
  }
  return map
}

// ------------------------------------------------------------------ mistake report

const TYPE_LOOKUP = new Map(MISTAKE_TYPES.map((t) => [t.toLowerCase().replace(/\s+/g, ' '), t]))

/**
 * "CX INR Mistake report": a header row (Date, CS Name, Subject, Chat ID, …,
 * Detailed Remark, PIC) and one row per finding. The summary table to the right
 * has no CS Name and is skipped.
 */
export function parseMistakeTab(rows: Rows, year: number, month: number, team: AgentTeam, sourceId: string, idByName?: Map<string, string>): ParseResult<QaMistake> {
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
      agentId: idByName?.get(norm(name)) ?? null,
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
