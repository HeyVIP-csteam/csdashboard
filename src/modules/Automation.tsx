import { useMemo } from 'react'
import clsx from 'clsx'
import { Bot, CircleCheck, CircleAlert, Gauge, MessagesSquare, UserRound } from 'lucide-react'
import { TARGETS, byMonth, containmentStatus, filterDaily, monthlyDailyAverage, pctChange, ptsChange, sumNullable, type ContainmentStatus } from '../../shared/kpi'
import { useData } from '../state/data'
import { useFilters } from '../state/filters'
import { useFilteredAnalytics } from '../lib/useAnalytics'
import { DEF } from '../lib/definitions'
import { fmtDate, fmtDateShort, fmtInt, fmtMonthProgress, fmtPct } from '../lib/format'
import { Badge, Card } from '../components/ui/primitives'
import { KpiCard } from '../components/ui/KpiCard'
import { DataTable } from '../components/ui/DataTable'
import { SERIES, TrendChart } from '../components/charts/charts'

const targetLabel = () => `${Math.round(TARGETS.containment * 100)}%`

function StatusBadge({ status }: { status: ContainmentStatus | null }) {
  if (!status) return <span className="text-ink-3">N/A</span>
  return status === 'good' ? (
    <Badge tone="good" icon={<CircleCheck size={12} />}>
      Good
    </Badge>
  ) : (
    <Badge tone="bad" icon={<CircleAlert size={12} />}>
      Low
    </Badge>
  )
}

/** Count with its share of the month's total, e.g. "81,818 (28%)". */
function CountShare({ value, total }: { value: number | null; total: number | null }) {
  if (value === null) return <span className="text-ink-3">N/A</span>
  return (
    <span>
      {fmtInt(value)} <span className="text-ink-3">({total ? fmtPct(value / total, 0) : 'N/A'})</span>
    </span>
  )
}

export function AutomationPage() {
  const { current: c, prior: p } = useFilteredAnalytics()
  const { dataset, latestDate } = useData()
  const { range, brands } = useFilters()
  const year = range.to.slice(0, 4)

  const months = useMemo(
    () =>
      byMonth(filterDaily(dataset.daily, { from: `${year}-01-01`, to: `${year}-12-31` }, brands)).map((m) => ({
        ...m,
        label: fmtMonthProgress(m.month, latestDate),
        status: containmentStatus(m.automationRate),
      })),
    [dataset, year, brands, latestDate],
  )

  // The chart uses the average per day so a month still in progress does not look like a drop.
  const monthlyAvg = useMemo(
    () => monthlyDailyAverage(filterDaily(dataset.daily, { from: `${year}-01-01`, to: `${year}-12-31` }, brands)).map((m) => ({ ...m, label: fmtMonthProgress(m.month, latestDate) })),
    [dataset, year, brands, latestDate],
  )

  const yearAgent = sumNullable(months.map((m) => m.agent))
  const yearBot = sumNullable(months.map((m) => m.bot))
  const yearTotal = sumNullable([yearAgent, yearBot])
  const goodMonths = months.filter((m) => m.status === 'good').length

  const status = containmentStatus(c.volume.automationRate)
  const ratePoints = c.points.map((x) => ({ date: x.date, rate: x.automationRate === null ? null : Math.round(x.automationRate * 1000) / 10 }))

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          icon={<Gauge size={14} />}
          label="Containment rate"
          value={fmtPct(c.volume.automationRate, 0)}
          hint={DEF.automation}
          delta={{ value: ptsChange(c.volume.automationRate, p.volume.automationRate), unit: 'pts' }}
          sub={
            status && (
              <span className={clsx('inline-flex items-center gap-1 font-medium', status === 'good' ? 'text-good' : 'text-bad')}>
                {status === 'good' ? <CircleCheck size={12} /> : <CircleAlert size={12} />}
                {status === 'good' ? 'On target' : 'Below target'} ({targetLabel()})
              </span>
            )
          }
        />
        <KpiCard icon={<Bot size={14} />} label="Bot chats" value={fmtInt(c.volume.bot)} hint={DEF.bot} delta={{ value: pctChange(c.volume.bot, p.volume.bot), unit: 'pct' }} sub="Resolved by bot" />
        <KpiCard icon={<UserRound size={14} />} label="Agent chats" value={fmtInt(c.volume.agent)} hint={DEF.agent} delta={{ value: pctChange(c.volume.agent, p.volume.agent), unit: 'pct', lowerIsBetter: true }} sub="Handled by agents" />
        <KpiCard icon={<MessagesSquare size={14} />} label="Total chats" value={fmtInt(c.volume.total)} hint={DEF.total} delta={{ value: pctChange(c.volume.total, p.volume.total), unit: 'pct' }} sub="Bot + agent" />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title={`Bot vs agent by month · ${year} · avg per day`} hint="Average chats per day in each month, so a month still in progress (*) compares fairly.">
          <TrendChart
            data={monthlyAvg}
            height={392}
            xKey="label"
            valueFormat={fmtInt}
            series={[
              { key: 'agent', label: 'Agent', color: SERIES.agent },
              { key: 'bot', label: 'Bot', color: SERIES.bot },
            ]}
          />
        </Card>

        <Card title={`Containment by month · ${year}`} hint={`Bot-only share of each month’s chats. Target ${targetLabel()}.`}>
          <ul className="space-y-3">
            {months.map((m) => {
              const pct = m.automationRate === null ? 0 : m.automationRate * 100
              return (
                <li key={m.month} className="grid grid-cols-[3rem_1fr_3.5rem] items-center gap-3 text-[13px]">
                  <span className="text-ink-2">{m.label}</span>
                  <div className="relative h-2 rounded-full bg-canvas">
                    <div className={clsx('h-2 rounded-full', m.status === 'good' ? 'bg-good' : 'bg-bad')} style={{ width: `${Math.min(100, pct)}%` }} />
                    <div className="absolute -top-1 h-4 w-px bg-ink-3" style={{ left: `${TARGETS.containment * 100}%` }} aria-hidden />
                  </div>
                  <span className={clsx('text-right font-semibold tabular', m.status === 'good' ? 'text-good' : m.status === 'low' ? 'text-bad' : 'text-ink-3')}>{fmtPct(m.automationRate, 0)}</span>
                </li>
              )
            })}
          </ul>
          <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-line pt-3 text-xs text-ink-2">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-good" /> Good (≥ {targetLabel()})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-bad" /> Low (&lt; {targetLabel()})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-px bg-ink-3" /> Target
            </span>
            <span className="ml-auto font-medium text-ink">
              {goodMonths} of {months.length} months on target
            </span>
          </div>
        </Card>
      </div>

      <Card className="mt-4" title={`Monthly bot / agent breakdown · ${year}`}>
        <DataTable
          rows={months}
          rowKey={(r) => r.month}
          defaultSort={{ key: 'month', dir: 'asc' }}
          columns={[
            { key: 'month', header: 'Month', headerAlign: 'center', render: (r) => <span className="font-semibold text-ink">{r.label}</span>, sortValue: (r) => r.month },
            { key: 'total', header: 'Total', align: 'right', headerAlign: 'center', render: (r) => <span className="font-medium text-ink">{fmtInt(r.total)}</span>, sortValue: (r) => r.total },
            { key: 'agent', header: 'Agent', align: 'right', headerAlign: 'center', render: (r) => <CountShare value={r.agent} total={r.total} />, sortValue: (r) => r.agent },
            { key: 'bot', header: 'Bot', align: 'right', headerAlign: 'center', render: (r) => <CountShare value={r.bot} total={r.total} />, sortValue: (r) => r.bot },
            { key: 'rate', header: 'Containment', align: 'right', headerAlign: 'center', render: (r) => <span className="font-semibold">{fmtPct(r.automationRate, 0)}</span>, sortValue: (r) => r.automationRate },
            { key: 'status', header: 'Status', align: 'center', render: (r) => <StatusBadge status={r.status} />, sortValue: (r) => r.status },
          ]}
        />
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-b-lg border-x border-b border-line-strong bg-canvas px-3 py-2.5 text-[13px] font-semibold text-ink tabular">
          <span>{year} total</span>
          <span className="flex flex-wrap gap-6">
            <span>Total {fmtInt(yearTotal)}</span>
            <span>
              Agent <CountShare value={yearAgent} total={yearTotal} />
            </span>
            <span>
              Bot <CountShare value={yearBot} total={yearTotal} />
            </span>
            <span>Containment {fmtPct(yearTotal && yearBot !== null ? yearBot / yearTotal : null, 0)}</span>
          </span>
        </div>
      </Card>

      <Card className="mt-4" title="Daily containment rate" hint={`Selected period. Target ${targetLabel()}.`}>
        <TrendChart
          data={ratePoints}
          xKey="date"
          xFormat={fmtDateShort}
          labelFormat={(d) => fmtDate(d, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
          valueFormat={(v) => (v === null ? 'N/A' : `${v.toFixed(1)}%`)}
          axisFormat={(v) => (v === null ? '' : `${v}%`)}
          series={[{ key: 'rate', label: 'Containment rate', color: SERIES.bot }]}
        />
      </Card>
    </>
  )
}
