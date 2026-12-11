import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { addDays, WEEKDAYS, weekdayIndex } from '../../shared/dates'
import { BRANDS } from '../../shared/types'
import { byBrand, pctChange, ptsChange, summariseAgents } from '../../shared/kpi'
import { useData } from '../state/data'
import { useRangeAnalytics } from '../lib/useAnalytics'
import { DEF } from '../lib/definitions'
import { fmtDate, fmtDateShort, fmtDuration, fmtInt, fmtPct } from '../lib/format'
import { Badge, Button, Card, EmptyState, PageHeader, inputClass } from '../components/ui/primitives'
import { DeltaChip, KpiCard } from '../components/ui/KpiCard'
import { DataTable } from '../components/ui/DataTable'
import { BRAND_COLORS, SERIES, TrendChart } from '../components/charts/charts'

export function DailyReportPage() {
  const { latestDate, earliestDate } = useData()
  const [date, setDate] = useState(latestDate)

  const day = useMemo(() => ({ from: date, to: date }), [date])
  const prevDay = useMemo(() => ({ from: addDays(date, -1), to: addDays(date, -1) }), [date])
  const lastWeek = useMemo(() => ({ from: addDays(date, -7), to: addDays(date, -7) }), [date])
  const trailing = useMemo(() => ({ from: addDays(date, -13), to: date }), [date])

  const d = useRangeAnalytics(day, true)
  const pd = useRangeAnalytics(prevDay, true)
  const lw = useRangeAnalytics(lastWeek, true)
  const tr = useRangeAnalytics(trailing, true)

  const brandToday = byBrand(d.daily, BRANDS)
  const brandPrev = byBrand(pd.daily, BRANDS)
  const agents = summariseAgents(d.weeks)
  const week = d.weeks[0]
  const hasData = d.volume.total !== null

  const compare = (cur: number | null, prev: number | null, wk: number | null, rate = false) => (
    <div className="flex flex-col gap-0.5">
      <DeltaChip delta={{ value: rate ? ptsChange(cur, prev) : pctChange(cur, prev), unit: rate ? 'pts' : 'pct', neutral: !rate }} label="vs previous day" />
      <DeltaChip delta={{ value: rate ? ptsChange(cur, wk) : pctChange(cur, wk), unit: rate ? 'pts' : 'pct', neutral: !rate }} label={`vs last ${WEEKDAYS[weekdayIndex(date)]}`} />
    </div>
  )

  return (
    <>
      <PageHeader
        title="Daily Report"
        description="One day’s operations, compared with the previous day and the same weekday last week."
        actions={
          <div className="flex items-center gap-1">
            <Button variant="ghost" aria-label="Previous day" disabled={date <= earliestDate} onClick={() => setDate(addDays(date, -1))}>
              <ChevronLeft size={16} />
            </Button>
            <input type="date" className={inputClass + ' w-40'} value={date} min={earliestDate} max={latestDate} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Report date" />
            <Button variant="ghost" aria-label="Next day" disabled={date >= latestDate} onClick={() => setDate(addDays(date, 1))}>
              <ChevronRight size={16} />
            </Button>
          </div>
        }
      />

      <div className="mb-4 flex items-center gap-2 text-sm text-ink-2">
        <span className="font-medium text-ink">{fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
        {!hasData && <Badge tone="warn">No data recorded for this day</Badge>}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Total conversations" value={fmtInt(d.volume.total)} hint={DEF.total} sub={compare(d.volume.total, pd.volume.total, lw.volume.total)} />
        <KpiCard label="Agent-handled" value={fmtInt(d.volume.agent)} hint={DEF.agent} sub={compare(d.volume.agent, pd.volume.agent, lw.volume.agent)} />
        <KpiCard label="Bot-handled" value={fmtInt(d.volume.bot)} hint={DEF.bot} sub={compare(d.volume.bot, pd.volume.bot, lw.volume.bot)} />
        <KpiCard label="Automation rate" value={fmtPct(d.volume.automationRate)} hint={DEF.automation} sub={compare(d.volume.automationRate, pd.volume.automationRate, lw.volume.automationRate, true)} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3" title="Last 14 days" subtitle={`Ending ${fmtDate(date)}`}>
          <TrendChart data={tr.points} xKey="date" xFormat={fmtDateShort} labelFormat={(x) => fmtDate(x)} valueFormat={fmtInt} series={[{ key: 'total', label: 'Total', color: SERIES.total }, { key: 'agent', label: 'Agent', color: SERIES.agent }, { key: 'bot', label: 'Bot', color: SERIES.bot }]} />
        </Card>
        <Card className="xl:col-span-2" title="By brand" subtitle="This day vs previous day">
          <DataTable
            dense
            rows={brandToday}
            rowKey={(r) => r.brand}
            columns={[
              {
                key: 'brand',
                header: 'Brand',
                render: (r) => (
                  <span className="flex items-center gap-2 font-medium text-ink">
                    <span className="h-2 w-2 rounded-full" style={{ background: BRAND_COLORS[r.brand] }} />
                    {r.brand}
                  </span>
                ),
              },
              { key: 'agent', header: 'Agent', align: 'right', render: (r) => fmtInt(r.agent), sortValue: (r) => r.agent },
              { key: 'bot', header: 'Bot', align: 'right', render: (r) => fmtInt(r.bot), sortValue: (r) => r.bot },
              { key: 'total', header: 'Total', align: 'right', render: (r) => <span className="font-medium text-ink">{fmtInt(r.total)}</span>, sortValue: (r) => r.total },
              {
                key: 'chg',
                header: 'vs prev',
                align: 'right',
                render: (r) => <DeltaChip delta={{ value: pctChange(r.total, brandPrev.find((b) => b.brand === r.brand)?.total ?? null), unit: 'pct', neutral: true }} label="" />,
              },
            ]}
          />
        </Card>
      </div>

      <Card className="mt-4" title="Agent performance — reporting week" subtitle={week ? `Week ${week.weekIndex} of ${fmtDate(week.weekStart, { month: 'long', year: 'numeric' })}: ${fmtDate(week.weekStart)} – ${fmtDate(week.weekEnd)} · Internal CX team. Agent metrics are recorded weekly, not daily.` : 'Agent metrics are recorded weekly'}>
        {agents.length ? (
          <DataTable
            rows={agents}
            rowKey={(r) => r.agentId}
            defaultSort={{ key: 'chats', dir: 'desc' }}
            columns={[
              { key: 'id', header: 'ID', render: (r) => <span className="text-ink-3">{r.agentId}</span> },
              { key: 'name', header: 'Agent', render: (r) => <span className="font-medium text-ink">{r.agentName}</span>, sortValue: (r) => r.agentName },
              { key: 'chats', header: 'Chats', align: 'right', render: (r) => fmtInt(r.chats), sortValue: (r) => r.chats },
              { key: 'frt', header: 'FRT', align: 'right', render: (r) => fmtDuration(r.frtSec), sortValue: (r) => r.frtSec },
              { key: 'mrt', header: 'MRT', align: 'right', render: (r) => fmtDuration(r.mrtSec), sortValue: (r) => r.mrtSec },
              { key: 'aht', header: 'AHT', align: 'right', render: (r) => fmtDuration(r.ahtSec), sortValue: (r) => r.ahtSec },
              { key: 'csat', header: 'CSAT', align: 'right', render: (r) => fmtPct(r.csatRate, 2), sortValue: (r) => r.csatRate },
            ]}
          />
        ) : (
          <EmptyState title="No agent data for this week yet" />
        )}
      </Card>
    </>
  )
}
