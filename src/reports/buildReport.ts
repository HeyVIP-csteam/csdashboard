/**
 * Standalone management report: one self-contained HTML file (inline CSS and
 * SVG, logo embedded, no scripts, no network) that opens offline, prints to A4
 * and can be saved as PDF. Every figure is computed with shared/kpi.ts, the same
 * functions the dashboard pages use, so a report never disagrees with the screen.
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
  type SlaMetric,
} from '../../shared/kpi'
import { fmtCompact, fmtDate, fmtDuration, fmtInt, fmtMonth, fmtPct, fmtTarget } from '../lib/format'

export type ReportKind = 'daily' | 'weekly' | 'monthly' | 'custom'
export type ReportSection = 'volume' | 'automation' | 'sla' | 'qa' | 'peaks'

export const KIND_LABEL: Record<ReportKind, string> = { daily: 'Daily Report', weekly: 'Weekly Report', monthly: 'Monthly Report', custom: 'Management Report' }
export const SECTION_LABEL: Record<ReportSection, string> = { volume: 'Conversation volume', automation: 'Automation', sla: 'SLA performance', qa: 'QA mistakes', peaks: 'Peaks & valleys' }

export interface ReportInput {
  kind: ReportKind
  range: DateRange
  team: Team | 'all'
  sections: ReportSection[]
  data: Dataset
  generatedBy: string
  generatedAt: Date
  logoDataUrl: string | null
}

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
const safeUrl = (u: string | null) => (u && /^https?:\/\//i.test(u) ? esc(u) : null)
const C = { total: '#111827', agent: '#2563eb', bot: '#ea7a1a', good: '#15803d', bad: '#c2410c', grid: '#e5e7eb', ink3: '#6b7280' }

/** Green when the change is good, red when bad (same rule as the dashboard). */
function delta(value: number | null, unit: 'pct' | 'pts' | 'sec', lowerIsBetter = false, label = '') {
  if (value === null) return `<span class="d na">no prior data</span>`
  const flat = unit === 'sec' ? Math.abs(value) < 0.5 : unit === 'pts' ? Math.abs(value) < 0.05 : Math.abs(value) < 0.0005
  const good = lowerIsBetter ? value < 0 : value > 0
  const cls = flat ? 'flat' : good ? 'up' : 'down'
  const arrow = flat ? '–' : value > 0 ? '▲' : '▼'
  const abs = Math.abs(value)
  const txt = unit === 'pct' ? `${(abs * 100).toFixed(1)}%` : unit === 'pts' ? `${abs.toFixed(1)} pts` : `${abs.toFixed(0)}s`
  return `<span class="d ${cls}">${arrow} ${txt}</span>${label ? ` <span class="dl">${esc(label)}</span>` : ''}`
}

const secDelta = (a: number | null, b: number | null) => (a !== null && b !== null ? a - b : null)

function tile(label: string, value: string, deltas: string[] = [], note = '') {
  return `<div class="tile"><div class="tl">${esc(label)}</div><div class="tv">${esc(value)}</div>${deltas.map((d) => `<div class="td">${d}</div>`).join('')}${note ? `<div class="tn">${esc(note)}</div>` : ''}</div>`
}

/** Line chart as inline SVG. Null values break the line instead of dropping to zero. */
function lineChart(labels: string[], series: { name: string; color: string; values: (number | null)[] }[], fmt: (v: number) => string = fmtCompact) {
  const W = 760
  const H = 230
  const L = 48
  const R = 12
  const T = 14
  const B = 28
  const all = series.flatMap((s) => s.values.filter((v): v is number => v !== null))
  if (!all.length) return '<p class="muted">No data in this period.</p>'
  // Round the top of the axis up to a tidy number (1, 2, 2.5, 5 × 10^n) so the four gridlines get round labels.
  const raw = Math.max(...all) || 1
  const mag = 10 ** Math.floor(Math.log10(raw / 4))
  const stepVal = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((st) => st * 4 >= raw) ?? 10 * mag
  const max = stepVal * 4
  const step = (W - L - R) / Math.max(1, labels.length - 1)
  const x = (i: number) => L + i * step
  const y = (v: number) => T + (H - T - B) * (1 - v / max)
  const grid = [0, 0.25, 0.5, 0.75, 1]
    .map((f) => `<line x1="${L}" x2="${W - R}" y1="${y(max * f)}" y2="${y(max * f)}" stroke="${C.grid}"/><text x="${L - 6}" y="${y(max * f) + 4}" text-anchor="end" class="ax">${esc(fmt(max * f))}</text>`)
    .join('')
  const every = Math.ceil(labels.length / 12)
  const xl = labels.map((l, i) => (i % every === 0 || i === labels.length - 1 ? `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" class="ax">${esc(l)}</text>` : '')).join('')
  const paths = series
    .map((s) => {
      let d = ''
      let pen = false
      s.values.forEach((v, i) => {
        if (v === null) {
          pen = false
          return
        }
        d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`
        pen = true
      })
      const single = s.values.filter((v) => v !== null).length === 1 ? s.values.map((v, i) => (v === null ? '' : `<circle cx="${x(i)}" cy="${y(v)}" r="3" fill="${s.color}"/>`)).join('') : ''
      return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>${single}`
    })
    .join('')
  const legend = series.map((s) => `<span class="lg"><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')
  return `<div class="legend">${legend}</div><svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Line chart">${grid}${xl}${paths}</svg>`
}

function table(head: string[], rows: string[][], alignRight: number[] = []) {
  const th = head.map((h, i) => `<th${alignRight.includes(i) ? ' class="r"' : ''}>${esc(h)}</th>`).join('')
  const tr = rows.map((r) => `<tr>${r.map((c, i) => `<td${alignRight.includes(i) ? ' class="r"' : ''}>${c}</td>`).join('')}</tr>`).join('')
  return `<table><thead><tr>${th}</tr></thead><tbody>${tr || `<tr><td colspan="${head.length}" class="muted">No data in this period.</td></tr>`}</tbody></table>`
}

function section(title: string, body: string, note = '') {
  return `<section><h2>${esc(title)}</h2>${note ? `<p class="note">${esc(note)}</p>` : ''}${body}</section>`
}

export function periodLabel(kind: ReportKind, r: DateRange): string {
  if (kind === 'daily') return fmtDate(r.from, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  if (kind === 'monthly') return fmtMonth(r.from.slice(0, 7), 'long')
  return `${fmtDate(r.from)} – ${fmtDate(r.to)}`
}

export function reportFileName(kind: ReportKind, r: DateRange, team: Team | 'all'): string {
  const period = kind === 'daily' ? r.from : kind === 'monthly' ? r.from.slice(0, 7) : `${r.from}_to_${r.to}`
  return `HeyVIP ${KIND_LABEL[kind]} ${period}${team === 'all' ? '' : ` ${team}`}.html`
}

export function buildReport(input: ReportInput): string {
  const { kind, range, team, sections, generatedAt } = input
  const has = (s: ReportSection) => sections.includes(s)
  // Team applies to agent and QA figures; chat volume always covers both teams.
  const data: Dataset = team === 'all' ? input.data : { ...input.data, agentWeekly: input.data.agentWeekly.filter((r) => r.team === team), mistakes: input.data.mistakes.filter((r) => (r.team ?? 'Internal') === team) }
  const prev = kind === 'daily' ? { from: addDays(range.from, -1), to: addDays(range.from, -1) } : kind === 'monthly' ? previousMonth(range) : previousPeriod(range)
  const lastWeekDay = { from: addDays(range.from, -7), to: addDays(range.from, -7) }

  const cur = filterDaily(data.daily, range)
  const pre = filterDaily(data.daily, prev)
  const v = volumeTotals(cur)
  const pv = volumeTotals(pre)
  const wk = volumeTotals(filterDaily(data.daily, lastWeekDay))
  const prevLabel = kind === 'daily' ? 'vs previous day' : kind === 'monthly' ? 'vs previous month' : 'vs previous period'
  const wd = WEEKDAYS[weekdayIndex(range.from)]

  const vol = (cv: number | null, pvv: number | null, wkv: number | null, lowerIsBetter = false) =>
    kind === 'daily' ? [delta(pctChange(cv, pvv), 'pct', lowerIsBetter, prevLabel), delta(pctChange(cv, wkv), 'pct', lowerIsBetter, `vs last ${wd}`)] : [delta(pctChange(cv, pvv), 'pct', lowerIsBetter, prevLabel)]
  const rate = (cv: number | null, pvv: number | null, wkv: number | null) =>
    kind === 'daily' ? [delta(ptsChange(cv, pvv), 'pts', false, prevLabel), delta(ptsChange(cv, wkv), 'pts', false, `vs last ${wd}`)] : [delta(ptsChange(cv, pvv), 'pts', false, prevLabel)]

  const tiles = [
    tile('Total conversations', fmtInt(v.total), vol(v.total, pv.total, wk.total)),
    tile('Agent-handled', fmtInt(v.agent), vol(v.agent, pv.agent, wk.agent, true)),
    tile('Bot-handled', fmtInt(v.bot), vol(v.bot, pv.bot, wk.bot)),
    tile('Containment rate', fmtPct(v.automationRate), rate(v.automationRate, pv.automationRate, wk.automationRate), `Target ${Math.round(TARGETS.containment * 100)}%`),
    ...(kind === 'daily' ? [] : [tile('Avg per day', fmtInt(v.avgDaily), [delta(pctChange(v.avgDaily, pv.avgDaily), 'pct', false, prevLabel)], `${v.daysWithData} days with data`)]),
  ]

  const parts: string[] = [`<div class="tiles">${tiles.join('')}</div>`]

  // ---- volume
  if (has('volume')) {
    const chartRange = kind === 'daily' ? { from: addDays(range.from, -13), to: range.from } : range
    const days = eachDay(chartRange)
    const pts = byDate(filterDaily(data.daily, chartRange), days)
    const chart = lineChart(
      days.map((d) => fmtDate(d, { day: 'numeric', month: 'short' })),
      [
        { name: 'Total', color: C.total, values: pts.map((p) => p.total) },
        { name: 'Agent', color: C.agent, values: pts.map((p) => p.agent) },
        { name: 'Bot', color: C.bot, values: pts.map((p) => p.bot) },
      ],
    )
    const brandNow = byBrand(cur, BRANDS)
    const brandPrev = byBrand(pre, BRANDS)
    const brandRows = brandNow.map((b) => {
      const p = brandPrev.find((x) => x.brand === b.brand)
      return [esc(b.brand), fmtInt(b.agent), fmtInt(b.bot), `<b>${fmtInt(b.total)}</b>`, fmtPct(b.automationRate), delta(pctChange(b.total, p?.total ?? null), 'pct')]
    })
    const dailyRows =
      kind === 'daily'
        ? ''
        : table(
            ['Date', 'Agent', 'Bot', 'Total', 'Containment'],
            byDate(cur, eachDay(range)).map((p) => [esc(fmtDate(p.date, { weekday: 'short', day: 'numeric', month: 'short' })), fmtInt(p.agent), fmtInt(p.bot), `<b>${fmtInt(p.total)}</b>`, fmtPct(p.agent !== null && p.bot !== null && p.agent + p.bot > 0 ? p.bot / (p.agent + p.bot) : null)]),
            [1, 2, 3, 4],
          )
    parts.push(
      section(SECTION_LABEL.volume, `<h3>${kind === 'daily' ? 'Last 14 days' : 'Daily conversations'}</h3>${chart}<h3>By brand</h3>${table(['Brand', 'Agent', 'Bot', 'Total', 'Containment', prevLabel], brandRows, [1, 2, 3, 4, 5])}${dailyRows ? `<h3>Daily breakdown</h3>${dailyRows}` : ''}`),
    )
  }

  // ---- automation
  if (has('automation')) {
    const status = (r: number | null) => {
      const s = containmentStatus(r)
      return s === 'good' ? '<span class="pill good">Good</span>' : s === 'low' ? '<span class="pill bad">Low</span>' : '<span class="muted">N/A</span>'
    }
    const longPeriod = daysBetween(range.from, range.to) >= 27
    const year = range.to.slice(0, 4)
    const months = byMonth(data.daily.filter((r) => r.date.startsWith(year) && r.date <= range.to))
    const body =
      (longPeriod || kind === 'monthly'
        ? `<h3>By month · ${esc(year)}</h3>${table(
            ['Month', 'Total', 'Agent', 'Bot', 'Containment', 'Status'],
            months.map((m) => [esc(fmtMonth(m.month)), fmtInt(m.total), fmtInt(m.agent), fmtInt(m.bot), `<b>${fmtPct(m.automationRate)}</b>`, status(m.automationRate)]),
            [1, 2, 3, 4],
          )}`
        : '') +
      `<h3>By brand</h3>${table(
        ['Brand', 'Bot', 'Agent', 'Containment', 'Status'],
        byBrand(cur, BRANDS).map((b) => [esc(b.brand), fmtInt(b.bot), fmtInt(b.agent), `<b>${fmtPct(b.automationRate)}</b>`, status(b.automationRate)]),
        [1, 2, 3],
      )}`
    parts.push(section(SECTION_LABEL.automation, body, `Containment = bot-only chats ÷ all chats. Target ${Math.round(TARGETS.containment * 100)}%. Overall: ${fmtPct(v.automationRate)} (${prevLabel} ${fmtPct(pv.automationRate)}).`))
  }

  // ---- SLA
  if (has('sla')) {
    const weeks = weeksForRange(data.agentWeekly, range)
    const pweeks = weeksForRange(data.agentWeekly, prev)
    const t = teamSummary(weeks)
    const pt = teamSummary(pweeks)
    const target = (m: SlaMetric) => `Target ≤ ${fmtTarget(SLA_TARGETS[m])}`
    const agents = summariseAgents(weeks).filter((a) => (a.chats ?? 0) > 0).sort((a, b) => (b.chats ?? 0) - (a.chats ?? 0))
    const comp = slaCompliance(agents)
    const cell = (m: SlaMetric, v: number | null) => {
      const ok = v === null ? null : v <= SLA_TARGETS[m]
      return `<span class="${ok === null ? 'muted' : ok ? 'ok' : 'miss'}">${fmtDuration(v)}</span>`
    }
    const st = (a: (typeof agents)[number]) => {
      const s = slaStatus(a)
      return s === 'good' ? '<span class="pill good">Good</span>' : s === 'normal' ? '<span class="pill warn">Normal</span>' : s === 'average' ? '<span class="pill bad">Average</span>' : '<span class="muted">N/A</span>'
    }
    const weekSpan = weeks.length ? `${fmtDate(weeks.reduce((a, w) => (w.weekStart < a ? w.weekStart : a), weeks[0].weekStart))} – ${fmtDate(weeks.reduce((a, w) => (w.weekEnd > a ? w.weekEnd : a), weeks[0].weekEnd))}` : ''
    const body =
      `<div class="tiles">${[
        tile('Avg FRT', fmtDuration(t.frtSec), [delta(secDelta(t.frtSec, pt.frtSec), 'sec', true, prevLabel)], target('frtSec')),
        tile('Avg MRT', fmtDuration(t.mrtSec), [delta(secDelta(t.mrtSec, pt.mrtSec), 'sec', true, prevLabel)], target('mrtSec')),
        tile('Avg AHT', fmtDuration(t.ahtSec), [delta(secDelta(t.ahtSec, pt.ahtSec), 'sec', true, prevLabel)], target('ahtSec')),
        tile('CSAT (rating rate)', fmtPct(t.csatRate, 2), [delta(ptsChange(t.csatRate, pt.csatRate), 'pts', false, prevLabel)], `${agents.length} agents`),
      ].join('')}</div>` +
      `<p class="note">Meeting target: FRT ${comp.frtSec.met}/${comp.frtSec.measured} agents · MRT ${comp.mrtSec.met}/${comp.mrtSec.measured} · AHT ${comp.ahtSec.met}/${comp.ahtSec.measured}</p>` +
      table(
        ['Agent ID', 'Agent', 'Team', 'Chats', 'FRT', 'MRT', 'AHT', 'CSAT', 'Status'],
        agents.map((a) => [esc(a.agentId), `<b>${esc(a.agentName)}</b>`, esc(a.team), fmtInt(a.chats), cell('frtSec', a.frtSec), cell('mrtSec', a.mrtSec), cell('ahtSec', a.ahtSec), fmtPct(a.csatRate, 2), st(a)]),
        [3, 4, 5, 6, 7],
      )
    parts.push(section(SECTION_LABEL.sla, body, weekSpan ? `Skill report weeks overlapping this period (${weekSpan}). Averages are weighted by chats.` : 'No skill report weeks overlap this period.'))
  }

  // ---- QA
  if (has('qa')) {
    const m = mistakesInRange(data.mistakes, range).sort((a, b) => b.date.localeCompare(a.date))
    const pm = mistakesInRange(data.mistakes, prev)
    const types = [...countBy(m, (r) => r.type).entries()].sort((a, b) => b[1] - a[1])
    const agents = [...countBy(m, (r) => r.agentName).entries()].sort((a, b) => b[1] - a[1])
    const body =
      `<div class="tiles">${[
        tile('QA mistakes', fmtInt(m.length), [delta(pctChange(m.length, pm.length), 'pct', true, prevLabel)]),
        tile('Most common type', types[0]?.[0] ?? 'N/A', [], types[0] ? `${types[0][1]} of ${m.length}` : ''),
        tile('Most findings (agent)', agents[0]?.[0] ?? 'N/A', [], agents[0] ? `${agents[0][1]} findings` : ''),
      ].join('')}</div>` +
      `<div class="two"><div><h3>By type</h3>${table(['Type', 'Findings'], types.map(([k, n]) => [esc(k), fmtInt(n)]), [1])}</div><div><h3>By agent</h3>${table(['Agent', 'Findings'], agents.map(([k, n]) => [esc(k), fmtInt(n)]), [1])}</div></div>` +
      `<h3>Findings log</h3>${table(
        ['Date', 'Agent', 'Type', 'Remark', 'Logged by', 'Chat'],
        m.map((r) => [esc(fmtDate(r.date, { day: 'numeric', month: 'short' })), esc(r.agentName), esc(r.type), `<span class="remark">${esc(r.remark ?? '–')}</span>`, esc(r.pic ?? '–'), safeUrl(r.chatRef) ? `<a href="${safeUrl(r.chatRef)}" rel="noopener noreferrer">Open</a>` : '–']),
      )}`
    parts.push(section(SECTION_LABEL.qa, body))
  }

  // ---- peaks
  if (has('peaks') && kind !== 'daily') {
    const pts = byDate(cur, eachDay(range)).filter((p) => p.total !== null)
    const max = pts.reduce<(typeof pts)[number] | null>((a, p) => (!a || (p.total ?? 0) > (a.total ?? 0) ? p : a), null)
    const min = pts.reduce<(typeof pts)[number] | null>((a, p) => (!a || (p.total ?? 0) < (a.total ?? 0) ? p : a), null)
    const prof = weekdayProfile(byDate(cur, eachDay(range)))
    const avg = v.avgDaily
    const body =
      `<div class="tiles">${[
        tile('Busiest day', fmtInt(max?.total ?? null), [], max ? fmtDate(max.date, { weekday: 'short', day: 'numeric', month: 'short' }) : ''),
        tile('Quietest day', fmtInt(min?.total ?? null), [], min ? fmtDate(min.date, { weekday: 'short', day: 'numeric', month: 'short' }) : ''),
        tile('Avg per day', fmtInt(avg), [], `${v.daysWithData} days with data`),
      ].join('')}</div>` +
      `<h3>Average by weekday</h3>${table(
        ['Weekday', 'Days', 'Avg conversations', 'vs average'],
        prof.map((w) => [WEEKDAYS[w.weekday], String(w.days), fmtInt(w.avgTotal), w.avgTotal !== null && avg ? `${w.avgTotal >= avg ? '+' : '−'}${Math.abs(((w.avgTotal - avg) / avg) * 100).toFixed(0)}%` : '–']),
        [1, 2, 3],
      )}`
    parts.push(section(SECTION_LABEL.peaks, body))
  }

  const teamText = team === 'all' ? 'All teams' : team
  const synced = input.data.freshness.lastSuccessfulSync
  const logo = input.logoDataUrl ? `<img src="${input.logoDataUrl}" alt="HeyVIP" class="logo">` : '<span class="wordmark">HeyVIP</span>'
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(`HeyVIP ${KIND_LABEL[kind]} · ${periodLabel(kind, range)}`)}</title>
<style>${CSS}</style></head>
<body><div class="page">
<header class="hero">${logo}<div class="ht"><div class="kind">${esc(KIND_LABEL[kind])}</div><h1>${esc(periodLabel(kind, range))}</h1><div class="meta">INR Customer Service · ${esc(teamText)} · GMT+8</div></div></header>
${parts.join('\n')}
<footer>
<p>Source: INR Google Sheets (chat report, skill report, mistake report)${synced ? `, last synced ${esc(stamp(new Date(synced)))}` : ''}. N/A means no data was recorded; it is never counted as zero. Chat volume covers all teams; agent and QA figures cover ${esc(teamText)}.</p>
<p>Generated ${esc(stamp(generatedAt))} by ${esc(input.generatedBy)} · HeyVIP Dashboard</p>
</footer>
</div></body></html>`
}

function previousMonth(r: DateRange): DateRange {
  const [y, m] = r.from.split('-').map(Number)
  const py = m === 1 ? y - 1 : y
  const pm = m === 1 ? 12 : m - 1
  const last = new Date(Date.UTC(py, pm, 0)).getUTCDate()
  const len = daysBetween(r.from, r.to) // compare the same number of days (month to date vs same days last month)
  const to = Math.min(last, 1 + len)
  return { from: `${py}-${String(pm).padStart(2, '0')}-01`, to: `${py}-${String(pm).padStart(2, '0')}-${String(to).padStart(2, '0')}` }
}

const stamp = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(d) + ' GMT+8'

const CSS = `
*{box-sizing:border-box}body{margin:0;background:#eef1f5;font:13px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,Arial,sans-serif;color:#111827}
.page{max-width:900px;margin:24px auto;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 1px 3px rgba(16,24,40,.08)}
.hero{display:flex;align-items:center;gap:20px;padding:24px 32px;background:#0b1430;color:#fff}
.logo{height:40px;width:auto}.wordmark{font-weight:800;font-size:22px;color:#e8b64c}
.ht{border-left:1px solid rgba(255,255,255,.2);padding-left:20px}
.kind{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#e8b64c;font-weight:700}
h1{margin:2px 0 2px;font-size:22px;font-weight:700}.meta{font-size:12px;color:#c7cede}
section{margin:0 32px;padding:20px 0;border-top:1px solid #e5e7eb}
.page>.tiles{margin:0 32px;padding:24px 0 20px}
h2{margin:0 0 12px;font-size:16px}h3{margin:16px 0 8px;font-size:13px;color:#374151}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.tile{border:1px solid #e5e7eb;border-radius:10px;padding:12px 14px}
.tl{font-size:11px;color:#4b5563;font-weight:600}.tv{font-size:22px;font-weight:700;margin:4px 0 6px;font-variant-numeric:tabular-nums}
.td{font-size:11px}.tn{font-size:11px;color:#6b7280;margin-top:2px}
.d{font-weight:700;font-variant-numeric:tabular-nums}.d.up{color:${C.good}}.d.down{color:${C.bad}}.d.flat,.d.na{color:#6b7280;font-weight:500}.dl{color:#6b7280}
.legend{display:flex;gap:14px;font-size:11px;color:#4b5563;margin-bottom:4px}.lg i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:5px}
svg .ax{font-size:10px;fill:${C.ink3}}
table{width:100%;border-collapse:collapse;border:1px solid #d5d9e2;font-variant-numeric:tabular-nums}
th{background:#f7f8fa;text-align:left;font-size:10.5px;letter-spacing:.04em;text-transform:uppercase;color:#4b5563;padding:7px 9px;border-bottom:2px solid #d5d9e2;border-right:1px solid #e5e7eb}
td{padding:6px 9px;border-bottom:1px solid #e5e7eb;border-right:1px solid #e5e7eb;vertical-align:top}
th:last-child,td:last-child{border-right:0}tr:nth-child(even) td{background:#fafbfc}.r{text-align:right}
.remark{display:block;max-width:330px;white-space:normal}
.pill{display:inline-block;padding:1px 8px;border-radius:99px;font-size:11px;font-weight:600}.pill.good{background:#e7f6ec;color:${C.good}}.pill.bad{background:#fdecea;color:#b42318}.pill.warn{background:#fdf4e3;color:#9a6200}
.ok{color:${C.good};font-weight:600}.miss{color:#b42318;font-weight:600}.muted{color:#6b7280}.note{margin:-4px 0 12px;font-size:12px;color:#4b5563}
.two{display:grid;grid-template-columns:1fr 1fr;gap:16px}
a{color:#1d63c9}
footer{margin:0 32px;padding:16px 0 24px;border-top:1px solid #e5e7eb;font-size:11px;color:#6b7280}
@page{size:A4;margin:12mm}
@media print{body{background:#fff}.page{margin:0;max-width:none;box-shadow:none;border-radius:0}section,table,.tiles,svg{break-inside:avoid}tr{break-inside:avoid}.hero{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
@media (max-width:640px){.two{grid-template-columns:1fr}.hero{flex-direction:column;align-items:flex-start}.ht{border:0;padding:0}}
`
