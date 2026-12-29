import { Fragment, useMemo, useState } from 'react'
import clsx from 'clsx'
import { ArrowDown, ArrowUp, ChevronRight, CircleAlert, CircleCheck, Clock, Search, Star } from 'lucide-react'
import { SLA_TARGETS, meetsSla, ptsChange, slaCompliance, slaStatus, summariseAgents, teamSummary, type AgentSummary, type SlaMetric, type SlaStatus } from '../../shared/kpi'
import type { AgentDaily, AgentWeekly } from '../../shared/types'
import { useData } from '../state/data'
import { useFilteredAnalytics } from '../lib/useAnalytics'
import { DEF } from '../lib/definitions'
import { fmtDate, fmtDateShort, fmtDuration, fmtInt, fmtMonth, fmtPct, fmtTarget } from '../lib/format'
import { Badge, Card, EmptyState, inputClass } from '../components/ui/primitives'
import { KpiCard } from '../components/ui/KpiCard'

const targetText = (m: SlaMetric) => `≤ ${fmtTarget(SLA_TARGETS[m])}`
const METRIC_LABEL: Record<SlaMetric, string> = { frtSec: 'FRT', mrtSec: 'MRT', ahtSec: 'AHT' }
const METRIC_COLOR: Record<SlaMetric, string> = { frtSec: 'var(--color-s2)', mrtSec: 'var(--color-s1)', ahtSec: 'var(--color-s5)' }

/** Time value coloured by whether it meets its SLA target — with text, not colour alone. */
function SlaValue({ metric, value }: { metric: SlaMetric; value: number | null }) {
  const ok = meetsSla(metric, value)
  if (ok === null) return <span className="text-ink-3">N/A</span>
  return (
    <span
      title={`${METRIC_LABEL[metric]} target ${targetText(metric)} — ${ok ? 'met' : 'missed'}`}
      className={clsx('inline-flex min-w-16 justify-center rounded-md px-2 py-0.5 text-[12px] font-semibold tabular', ok ? 'bg-good-soft text-good' : 'bg-bad-soft text-bad')}
    >
      {fmtDuration(value)}
    </span>
  )
}

function StatusBadge({ status }: { status: SlaStatus | null }) {
  if (!status) return <span className="text-ink-3">N/A</span>
  if (status === 'good')
    return (
      <Badge tone="good" icon={<CircleCheck size={12} />}>
        Good
      </Badge>
    )
  if (status === 'normal')
    return (
      <Badge tone="warn" icon={<CircleCheck size={12} />}>
        Normal
      </Badge>
    )
  return (
    <Badge tone="bad" icon={<CircleAlert size={12} />}>
      Average
    </Badge>
  )
}

function TargetLine({ metric, value }: { metric: SlaMetric; value: number | null }) {
  const ok = meetsSla(metric, value)
  if (ok === null) return null
  return (
    <span className={clsx('inline-flex items-center gap-1 font-medium', ok ? 'text-good' : 'text-bad')}>
      {ok ? <CircleCheck size={12} /> : <CircleAlert size={12} />}
      {ok ? 'On target' : 'Over target'} ({targetText(metric)})
    </span>
  )
}

/** Level 2 and 3 of the agent table: months, each expandable into its reporting weeks. */
/** Every day of a week, up to the last day the sheet has data for. */
function eachDayOf(w: AgentWeekly): string[] {
  const out: string[] = []
  const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10) // Taipei
  for (let t = Date.parse(`${w.weekStart}T00:00:00Z`); t <= Date.parse(`${w.weekEnd}T00:00:00Z`); t += 86400000) {
    const iso = new Date(t).toISOString().slice(0, 10)
    if (iso >= today) break
    out.push(iso)
  }
  return out
}

function AgentMonths({ weeks, days = [] }: { weeks: AgentWeekly[]; days?: AgentDaily[] }) {
  const months = useMemo(() => {
    const keys = [...new Set(weeks.map((w) => w.month))].sort()
    return keys.map((month) => {
      const list = weeks.filter((w) => w.month === month).sort((a, b) => a.weekIndex - b.weekIndex)
      const sum = teamSummary(list)
      return { month, weeks: list, sum, status: slaStatus(sum) }
    })
  }, [weeks])
  const [openMonths, setOpenMonths] = useState<Set<string>>(new Set())
  const [openWeeks, setOpenWeeks] = useState<Set<string>>(new Set())
  const toggleWeek = (k: string) =>
    setOpenWeeks((prev) => {
      const next = new Set(prev)
      if (next.has(k)) next.delete(k)
      else next.add(k)
      return next
    })
  // 2027 DAILY SKILL REPORT: a month with daily rows opens each week to its days.
  const dailyMonths = useMemo(() => new Set(days.map((d) => d.date.slice(0, 7))), [days])
  const daysOf = (w: AgentWeekly) => days.filter((d) => d.date >= w.weekStart && d.date <= w.weekEnd).sort((a, b) => a.date.localeCompare(b.date))
  const dow = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })
  const toggle = (m: string) =>
    setOpenMonths((prev) => {
      const next = new Set(prev)
      if (next.has(m)) next.delete(m)
      else next.add(m)
      return next
    })
  const grid = 'grid grid-cols-[1.5rem_minmax(7rem,1.4fr)_repeat(5,minmax(4.5rem,1fr))_minmax(6rem,1fr)] items-center gap-x-3'
  const has = (w: AgentWeekly) => (w.chats ?? 0) > 0

  if (!months.length) return <p className="text-xs text-ink-3">No reporting weeks in this period.</p>
  return (
    <div className="space-y-2">
      <div className={clsx(grid, 'px-3 text-[10px] font-semibold uppercase tracking-wide text-ink-3')}>
        <span />
        <span>Month</span>
        <span className="text-right">Chats</span>
        <span className="text-right">FRT</span>
        <span className="text-right">MRT</span>
        <span className="text-right">AHT</span>
        <span className="text-right">CSAT</span>
        <span>Status</span>
      </div>
      {months.map((m) => {
        const isOpen = openMonths.has(m.month)
        return (
          <div key={m.month} className={clsx('overflow-hidden rounded-lg border bg-surface', isOpen ? 'border-accent/40' : 'border-line-strong')}>
            <button type="button" onClick={() => toggle(m.month)} aria-expanded={isOpen} className={clsx(grid, 'w-full px-3 py-2.5 text-left text-[13px] hover:bg-accent-soft/40')}>
              <ChevronRight size={14} className={clsx('text-ink-3 transition-transform', isOpen && 'rotate-90')} />
              <span className="font-semibold text-ink">
                {fmtMonth(m.month, 'long')}
                <span className={clsx('ml-2 rounded-full px-1.5 py-px text-[10px] font-semibold', dailyMonths.has(m.month) ? 'bg-accent-soft text-accent' : 'bg-canvas text-ink-3')}>
                  {dailyMonths.has(m.month) ? 'daily rows' : 'weekly'}
                </span>
              </span>
              <span className="text-right tabular text-ink-2">{fmtInt(m.sum.chats)}</span>
              <span className="text-right">
                <SlaValue metric="frtSec" value={m.sum.frtSec} />
              </span>
              <span className="text-right">
                <SlaValue metric="mrtSec" value={m.sum.mrtSec} />
              </span>
              <span className="text-right">
                <SlaValue metric="ahtSec" value={m.sum.ahtSec} />
              </span>
              <span className="text-right tabular text-ink-2">{fmtPct(m.sum.csatRate, 2)}</span>
              <span>
                <StatusBadge status={m.status} />
              </span>
            </button>
            {isOpen && (
              <div className="border-t border-line bg-canvas/50 px-3 py-2">
                <div className={clsx(grid, 'py-1.5 text-[10px] font-semibold uppercase tracking-wide text-ink-3')}>
                  <span />
                  <span>Week</span>
                  <span className="text-right">Chats</span>
                  <span className="text-right">FRT</span>
                  <span className="text-right">MRT</span>
                  <span className="text-right">AHT</span>
                  <span className="text-right">CSAT</span>
                  <span>Status</span>
                </div>
                {m.weeks.map((w) => {
                  const wk = `${w.weekStart}|${w.team}`
                  const byDay = dailyMonths.has(m.month)
                  const wOpen = byDay && openWeeks.has(wk)
                  const ds = wOpen ? daysOf(w) : []
                  return (
                    <Fragment key={w.weekStart}>
                      <div
                        role={byDay ? 'button' : undefined}
                        tabIndex={byDay ? 0 : undefined}
                        aria-expanded={byDay ? wOpen : undefined}
                        onClick={byDay ? () => toggleWeek(wk) : undefined}
                        onKeyDown={byDay ? (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), toggleWeek(wk)) : undefined}
                        className={clsx(grid, 'border-t border-line py-2 text-[12px]', byDay && 'cursor-pointer hover:bg-accent-soft/40')}
                      >
                        <span>{byDay && <ChevronRight size={13} className={clsx('text-ink-3 transition-transform', wOpen && 'rotate-90')} />}</span>
                        <span className="text-ink">
                          <span className="font-semibold">Week {w.weekIndex}</span>
                          <span className="ml-2 text-ink-3">
                            {fmtDateShort(w.weekStart)} – {fmtDateShort(w.weekEnd)}
                          </span>
                        </span>
                        <span className="text-right tabular text-ink-2">{fmtInt(w.chats)}</span>
                        <span className="text-right">
                          <SlaValue metric="frtSec" value={has(w) ? w.frtSec : null} />
                        </span>
                        <span className="text-right">
                          <SlaValue metric="mrtSec" value={has(w) ? w.mrtSec : null} />
                        </span>
                        <span className="text-right">
                          <SlaValue metric="ahtSec" value={has(w) ? w.ahtSec : null} />
                        </span>
                        <span className="text-right tabular text-ink-2">{has(w) ? fmtPct(w.csatRate, 2) : 'N/A'}</span>
                        <span>{has(w) ? <StatusBadge status={slaStatus(w)} /> : <span className="text-ink-3">No chats</span>}</span>
                      </div>
                      {wOpen && (
                        <div className="mb-2 ml-6 overflow-hidden rounded-lg border border-line bg-surface">
                          <div className={clsx(grid, 'bg-canvas/70 px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-ink-3')}>
                            <span />
                            <span>Day</span>
                            <span className="text-right">Chats</span>
                            <span className="text-right">FRT</span>
                            <span className="text-right">MRT</span>
                            <span className="text-right">AHT</span>
                            <span className="text-right">CSAT</span>
                            <span>Status</span>
                          </div>
                          {eachDayOf(w).map((iso) => {
                            const d = ds.find((x) => x.date === iso)
                            return (
                              <div key={iso} className={clsx(grid, 'border-t border-line px-2 py-1.5 text-[12px]')}>
                                <span />
                                <span className="text-ink">
                                  <span className="font-semibold">{fmtDateShort(iso)}</span>
                                  <span className="ml-2 text-ink-3">{dow(iso)}</span>
                                </span>
                                {d ? (
                                  <>
                                    <span className="text-right tabular text-ink-2">{fmtInt(d.chats)}</span>
                                    <span className="text-right">
                                      <SlaValue metric="frtSec" value={d.frtSec} />
                                    </span>
                                    <span className="text-right">
                                      <SlaValue metric="mrtSec" value={d.mrtSec} />
                                    </span>
                                    <span className="text-right">
                                      <SlaValue metric="ahtSec" value={d.ahtSec} />
                                    </span>
                                    <span className="text-right tabular text-ink-2">{fmtPct(d.csatRate, 2)}</span>
                                    <span>
                                      <StatusBadge status={slaStatus(d)} />
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    {[0, 1, 2, 3, 4].map((k) => (
                                      <span key={k} className="text-right text-ink-3">
                                        —
                                      </span>
                                    ))}
                                    <span className="text-ink-3">No chats</span>
                                  </>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </Fragment>
                  )
                })}
                {!dailyMonths.has(m.month) && days.length > 0 && <p className="border-t border-line pt-1.5 text-[11px] text-ink-3">This month’s Skill report is weekly — no daily rows.</p>}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

type SortKey = 'name' | 'chats' | 'frtSec' | 'mrtSec' | 'ahtSec' | 'csatRate'

export function SlaPage() {
  const { current: c, prior: p } = useFilteredAnalytics()
  const { dataset } = useData()
  const agents = useMemo(() => summariseAgents(c.weeks).map((a) => ({ ...a, status: slaStatus(a) })), [c.weeks])
  const activeAgents = agents.filter((a) => (a.chats ?? 0) > 0)
  const compliance = slaCompliance(activeAgents)
  const t = c.team
  const pt = p.team
  const secDelta = (a: number | null, b: number | null) => (a !== null && b !== null ? a - b : null)

  const [q, setQ] = useState('')
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'chats', dir: 'desc' })
  const [open, setOpen] = useState<Set<string>>(new Set())

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const list = needle ? agents.filter((a) => `${a.agentId} ${a.agentName}`.toLowerCase().includes(needle)) : agents
    const val = (a: AgentSummary) => (sort.key === 'name' ? a.agentName : a[sort.key])
    const dir = sort.dir === 'asc' ? 1 : -1
    return [...list].sort((a, b) => {
      const va = val(a)
      const vb = val(b)
      if (va === null) return 1
      if (vb === null) return -1
      return va < vb ? -dir : va > vb ? dir : 0
    })
  }, [agents, q, sort])

  const byAgentMax = Math.max(1, ...activeAgents.flatMap((a) => [a.frtSec ?? 0, a.mrtSec ?? 0]))
  const weeksLabel = c.weeks.length
    ? `${fmtDate(c.weeks.reduce((a, b) => (a.weekStart < b.weekStart ? a : b)).weekStart, { day: 'numeric', month: 'short' })} – ${fmtDate(c.weeks.reduce((a, b) => (a.weekEnd > b.weekEnd ? a : b)).weekEnd)}`
    : 'no complete weeks'

  const Th = ({ k, children }: { k?: SortKey; children: React.ReactNode; right?: boolean }) => {
    const active = k && sort.key === k
    return (
      <th
        scope="col"
        className={clsx(
          'whitespace-nowrap border-b-2 border-r border-b-line-strong border-r-line px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-2 last:border-r-0 text-center',
        )}
      >
        {k ? (
          <button
            type="button"
            className={clsx('inline-flex items-center gap-1 uppercase tracking-wide hover:text-ink', active && 'text-ink')}
            onClick={() => setSort({ key: k, dir: active && sort.dir === 'desc' ? 'asc' : 'desc' })}
          >
            {children}
            {active && (sort.dir === 'desc' ? <ArrowDown size={11} /> : <ArrowUp size={11} />)}
          </button>
        ) : (
          children
        )}
      </th>
    )
  }
  const td = 'whitespace-nowrap border-r border-line px-3 py-2.5 tabular last:border-r-0'

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          icon={<Clock size={14} />}
          label="Avg FRT"
          value={fmtDuration(t.frtSec)}
          hint={DEF.frt}
          delta={{ value: secDelta(t.frtSec, pt.frtSec), unit: 'sec', lowerIsBetter: true }}
          sub={<TargetLine metric="frtSec" value={t.frtSec} />}
        />
        <KpiCard
          icon={<Clock size={14} />}
          label="Avg MRT"
          value={fmtDuration(t.mrtSec)}
          hint={DEF.mrt}
          delta={{ value: secDelta(t.mrtSec, pt.mrtSec), unit: 'sec', lowerIsBetter: true }}
          sub={<TargetLine metric="mrtSec" value={t.mrtSec} />}
        />
        <KpiCard
          icon={<Clock size={14} />}
          label="Avg AHT"
          value={fmtDuration(t.ahtSec)}
          hint={DEF.aht}
          delta={{ value: secDelta(t.ahtSec, pt.ahtSec), unit: 'sec', lowerIsBetter: true }}
          sub={<TargetLine metric="ahtSec" value={t.ahtSec} />}
        />
        <KpiCard
          icon={<Star size={14} />}
          label="Avg CSAT"
          value={fmtPct(t.csatRate, 2)}
          hint={DEF.csat}
          delta={{ value: ptsChange(t.csatRate, pt.csatRate), unit: 'pts' }}
          sub={`Across ${activeAgents.length} agents`}
        />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-2" title="SLA compliance" hint="Share of agents with chats in the period whose volume-weighted average meets each target.">
          <ul className="space-y-5">
            {(['frtSec', 'mrtSec', 'ahtSec'] as const).map((m) => {
              const r = compliance[m]
              return (
                <li key={m}>
                  <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[13px]">
                    <span className="font-medium text-ink">
                      {METRIC_LABEL[m]} {targetText(m)}
                    </span>
                    <span className="tabular">
                      <span className="font-semibold text-ink">{fmtPct(r.rate, 0)}</span>
                      <span className="ml-2 text-xs text-ink-3">
                        {r.met} of {r.measured} agents
                      </span>
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-canvas">
                    <div className="h-2.5 rounded-full" style={{ width: `${(r.rate ?? 0) * 100}%`, background: METRIC_COLOR[m] }} />
                  </div>
                </li>
              )
            })}
          </ul>
          <p className="mt-5 border-t border-line pt-3 text-xs text-ink-3">
            {activeAgents.length} agents · {weeksLabel}
          </p>
        </Card>

        <Card className="xl:col-span-3" title="FRT / MRT by agent" hint={`Volume-weighted average per agent. Targets: FRT ${targetText('frtSec')}, MRT ${targetText('mrtSec')}.`}>
          <div className="mb-3 flex gap-4 text-[11px] text-ink-2">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: METRIC_COLOR.frtSec }} /> FRT
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: METRIC_COLOR.mrtSec }} /> MRT
            </span>
          </div>
          <ul className="max-h-[260px] space-y-2.5 overflow-y-auto pr-1">
            {[...activeAgents]
              .sort((a, b) => (b.frtSec ?? 0) - (a.frtSec ?? 0))
              .map((a) => (
                <li key={`${a.team}|${a.agentId}`} className="grid grid-cols-[minmax(0,9rem)_1fr] items-center gap-3 text-xs">
                  <span className="truncate text-ink-2" title={a.agentName}>
                    {a.agentName}
                  </span>
                  <div className="space-y-1">
                    {(['frtSec', 'mrtSec'] as const).map((m) => (
                      <div key={m} className="flex items-center gap-2">
                        <div className="h-1.5 flex-1 rounded-full bg-canvas">
                          <div className="h-1.5 rounded-full" style={{ width: `${((a[m] ?? 0) / byAgentMax) * 100}%`, background: METRIC_COLOR[m] }} />
                        </div>
                        <span className={clsx('w-14 text-right font-medium tabular', meetsSla(m, a[m]) === false ? 'text-bad' : 'text-ink')}>{fmtDuration(a[m])}</span>
                      </div>
                    ))}
                  </div>
                </li>
              ))}
          </ul>
        </Card>
      </div>

      <Card
        className="mt-4"
        title={`Agent SLA performance · ${weeksLabel}`}
        hint="Status: Good = all three SLAs met, Normal = two met, Average = one or none. Click ▸ for months, then a month for its weeks."
      >
        {agents.length === 0 ? (
          <EmptyState title="No complete reporting weeks in this period" />
        ) : (
          <>
            <div className="relative mb-3 max-w-xs">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search agent or PSD…" className={clsx(inputClass, 'pl-8')} aria-label="Search agents" />
            </div>
            <div className="overflow-x-auto rounded-lg border border-line-strong">
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="bg-canvas">
                    <th className="w-8 border-b-2 border-r border-b-line-strong border-r-line" aria-label="Expand" />
                    <Th>PSD</Th>
                    <Th k="name">Agent</Th>
                    <Th>Team</Th>
                    <Th k="chats" right>
                      Chats
                    </Th>
                    <Th k="frtSec" right>
                      FRT
                    </Th>
                    <Th k="mrtSec" right>
                      MRT
                    </Th>
                    <Th k="ahtSec" right>
                      AHT
                    </Th>
                    <Th k="csatRate" right>
                      CSAT
                    </Th>
                    <Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((a) => {
                    const key = `${a.team}|${a.agentId}`
                    const isOpen = open.has(key)
                    const weeks = c.weeks.filter((w) => w.agentId === a.agentId && w.team === a.team).sort((x, y) => x.weekStart.localeCompare(y.weekStart))
                    return (
                      <Fragment key={key}>
                        <tr className={clsx('border-b border-line-strong/70 even:bg-canvas/40 hover:bg-accent-soft/50', isOpen && 'bg-accent-soft/40')}>
                          <td className="border-r border-line px-1 text-center">
                            <button
                              type="button"
                              aria-expanded={isOpen}
                              aria-label={`${isOpen ? 'Hide' : 'Show'} monthly figures for ${a.agentName}`}
                              onClick={() =>
                                setOpen((prev) => {
                                  const next = new Set(prev)
                                  if (next.has(key)) next.delete(key)
                                  else next.add(key)
                                  return next
                                })
                              }
                              className="rounded p-1 text-ink-3 hover:bg-canvas hover:text-ink"
                            >
                              <ChevronRight size={14} className={clsx('transition-transform', isOpen && 'rotate-90')} />
                            </button>
                          </td>
                          <td className={clsx(td, 'font-medium text-accent')}>{a.agentId}</td>
                          <td className={clsx(td, 'font-semibold text-ink')}>{a.agentName}</td>
                          <td className={td}>
                            <Badge>{a.team}</Badge>
                          </td>
                          <td className={clsx(td, 'text-right')}>{fmtInt(a.chats)}</td>
                          <td className={clsx(td, 'text-right')}>
                            <SlaValue metric="frtSec" value={a.frtSec} />
                          </td>
                          <td className={clsx(td, 'text-right')}>
                            <SlaValue metric="mrtSec" value={a.mrtSec} />
                          </td>
                          <td className={clsx(td, 'text-right')}>
                            <SlaValue metric="ahtSec" value={a.ahtSec} />
                          </td>
                          <td className={clsx(td, 'text-right')}>{fmtPct(a.csatRate, 2)}</td>
                          <td className={td}>
                            <StatusBadge status={a.status} />
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="border-b border-line-strong/70 bg-canvas/60">
                            <td colSpan={10} className="px-3 py-3 sm:pl-10">
                              <AgentMonths weeks={weeks} days={(dataset.agentDaily ?? []).filter((d) => d.agentId === a.agentId && d.team === a.team)} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-[11px] text-ink-3">
              {rows.length} agents · targets FRT {targetText('frtSec')}, MRT {targetText('mrtSec')}, AHT {targetText('ahtSec')}
            </p>
          </>
        )}
      </Card>
    </>
  )
}
