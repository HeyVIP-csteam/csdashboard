import { useMemo } from 'react'
import { Info, TrendingDown, TrendingUp } from 'lucide-react'
import { WEEKDAYS, weekStartOf, weekdayIndex } from '../../shared/dates'
import { BRANDS, type Brand } from '../../shared/types'
import { byDate, weekdayProfile, type DayPoint } from '../../shared/kpi'
import { eachDay } from '../../shared/dates'
import { useFilters } from '../state/filters'
import { useFilteredAnalytics } from '../lib/useAnalytics'
import { fmtDate, fmtDateShort, fmtInt, fmtPct } from '../lib/format'
import { Card, PageHeader } from '../components/ui/primitives'
import { KpiCard } from '../components/ui/KpiCard'
import { CalendarHeatmap } from '../components/charts/CalendarHeatmap'
import { BRAND_COLORS, SERIES, TrendChart } from '../components/charts/charts'
import { DataTable } from '../components/ui/DataTable'

function extremes(points: DayPoint[]) {
  const withData = points.filter((p) => p.total !== null)
  if (!withData.length) return { max: null, min: null }
  const max = withData.reduce((a, b) => ((b.total as number) > (a.total as number) ? b : a))
  const min = withData.reduce((a, b) => ((b.total as number) < (a.total as number) ? b : a))
  return { max, min }
}

export function PeaksPage() {
  const { current: c } = useFilteredAnalytics()
  const { range } = useFilters()
  const { max, min } = extremes(c.points)
  const profile = weekdayProfile(c.points)
  const withAvg = profile.filter((w) => w.avgTotal !== null)
  const busiestWd = withAvg.length ? withAvg.reduce((a, b) => ((b.avgTotal as number) > (a.avgTotal as number) ? b : a)) : null
  const quietestWd = withAvg.length ? withAvg.reduce((a, b) => ((b.avgTotal as number) < (a.avgTotal as number) ? b : a)) : null

  const avg = (list: DayPoint[]) => {
    const v = list.filter((p) => p.total !== null).map((p) => p.total as number)
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
  }
  const weekdayAvg = avg(c.points.filter((p) => weekdayIndex(p.date) < 5))
  const weekendAvg = avg(c.points.filter((p) => weekdayIndex(p.date) >= 5))
  const overallAvg = avg(c.points)

  const weekly = useMemo(() => {
    const map = new Map<string, { week: string; agent: number; bot: number; days: number }>()
    for (const p of c.points) {
      if (p.total === null) continue
      const k = weekStartOf(p.date)
      const e = map.get(k) ?? { week: k, agent: 0, bot: 0, days: 0 }
      e.agent += p.agent ?? 0
      e.bot += p.bot ?? 0
      e.days += 1
      map.set(k, e)
    }
    return [...map.values()].sort((a, b) => a.week.localeCompare(b.week)).map((w) => ({ ...w, agent: Math.round(w.agent / w.days), bot: Math.round(w.bot / w.days), total: Math.round((w.agent + w.bot) / w.days), label: fmtDateShort(w.week), partial: w.days < 7 }))
  }, [c.points])

  const brandPeaks = useMemo(() => {
    const dates = eachDay(range)
    return BRANDS.map((brand: Brand) => {
      const pts = byDate(c.daily.filter((d) => d.brand === brand), dates)
      const e = extremes(pts)
      return { brand, peak: e.max, low: e.min, avg: avg(pts) }
    }).filter((b) => b.peak)
  }, [c.daily, range])

  // Insights: every sentence is computed from the data above; nothing is inferred beyond it.
  const insights: string[] = []
  if (busiestWd && quietestWd && overallAvg) {
    insights.push(`${WEEKDAYS[busiestWd.weekday]} is the busiest weekday on average (${fmtInt(busiestWd.avgTotal)} conversations, ${fmtPct((busiestWd.avgTotal as number) / overallAvg - 1, 0)} vs the daily average); ${WEEKDAYS[quietestWd.weekday]} is the quietest (${fmtInt(quietestWd.avgTotal)}).`)
  }
  if (weekdayAvg && weekendAvg) {
    const diff = weekendAvg / weekdayAvg - 1
    insights.push(`Weekend days average ${fmtInt(weekendAvg)} conversations vs ${fmtInt(weekdayAvg)} on weekdays (${diff >= 0 ? '+' : ''}${fmtPct(diff, 0)}).`)
  }
  if (max && min) insights.push(`The single busiest day was ${fmtDate(max.date)} (${fmtInt(max.total)}); the quietest was ${fmtDate(min.date)} (${fmtInt(min.total)}).`)

  return (
    <>
      <PageHeader title="Chat Peaks & Valleys" description="When demand is high and low, by day, weekday, week and month." />

      <div className="mb-4 flex items-start gap-2 rounded-lg border border-line bg-surface px-4 py-3 text-xs text-ink-2">
        <Info size={14} className="mt-0.5 shrink-0 text-accent" />
        The source sheets record daily totals only, so peaks are analysed by day and weekday. Hour-of-day analysis will appear automatically if hourly data is added to the sheets later.
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard icon={<TrendingUp size={14} />} label="Busiest day" value={max ? fmtInt(max.total) : 'N/A'} sub={max ? fmtDate(max.date, { weekday: 'short', day: 'numeric', month: 'short' }) : undefined} />
        <KpiCard icon={<TrendingDown size={14} />} label="Quietest day" value={min ? fmtInt(min.total) : 'N/A'} sub={min ? fmtDate(min.date, { weekday: 'short', day: 'numeric', month: 'short' }) : undefined} />
        <KpiCard label="Busiest weekday (avg)" value={busiestWd ? WEEKDAYS[busiestWd.weekday] : 'N/A'} sub={busiestWd ? `${fmtInt(busiestWd.avgTotal)} per day · ${busiestWd.days} days` : undefined} />
        <KpiCard label="Weekend vs weekday" value={weekendAvg && weekdayAvg ? `${weekendAvg >= weekdayAvg ? '+' : ''}${fmtPct(weekendAvg / weekdayAvg - 1, 0)}` : 'N/A'} sub={weekendAvg && weekdayAvg ? `${fmtInt(weekendAvg)} vs ${fmtInt(weekdayAvg)} per day` : undefined} />
      </div>

      <Card className="mt-4" title="Daily volume heatmap" subtitle="Rows: weekday · Columns: week · Colour: total conversations">
        <CalendarHeatmap points={c.points} />
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card title="Average by weekday" subtitle="Days with data only">
          <TrendChart data={profile.map((w) => ({ label: WEEKDAYS[w.weekday], avg: w.avgTotal === null ? null : Math.round(w.avgTotal) }))} xKey="label" valueFormat={fmtInt} series={[{ key: 'avg', label: 'Avg conversations / day', color: SERIES.total }]} />
        </Card>
        <Card className="xl:col-span-2" title="Weekly volume (average per day)" subtitle="Monday-start weeks · daily average, so partial weeks compare fairly">
          <TrendChart data={weekly} xKey="label" labelFormat={(l) => { const w = weekly.find((x) => x.label === l); return `Week of ${l} · avg per day${w?.partial ? ` (${w.days} days with data)` : ''}` }} valueFormat={fmtInt} series={[{ key: 'total', label: 'Total', color: SERIES.total }, { key: 'agent', label: 'Agent', color: SERIES.agent }, { key: 'bot', label: 'Bot', color: SERIES.bot }]} />
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Peaks and lows by brand">
          <DataTable
            dense
            rows={brandPeaks}
            rowKey={(r) => r.brand}
            columns={[
              { key: 'brand', header: 'Brand', render: (r) => <span className="flex items-center gap-2 font-medium text-ink"><span className="h-2 w-2 rounded-full" style={{ background: BRAND_COLORS[r.brand] }} />{r.brand}</span> },
              { key: 'avg', header: 'Avg / day', align: 'right', render: (r) => fmtInt(r.avg), sortValue: (r) => r.avg },
              { key: 'peak', header: 'Peak day', render: (r) => (r.peak ? `${fmtDate(r.peak.date, { day: 'numeric', month: 'short' })} · ${fmtInt(r.peak.total)}` : 'N/A') },
              { key: 'low', header: 'Lowest day', render: (r) => (r.low ? `${fmtDate(r.low.date, { day: 'numeric', month: 'short' })} · ${fmtInt(r.low.total)}` : 'N/A') },
            ]}
          />
        </Card>
        <Card title="Workforce planning notes" subtitle="Computed from the selected period">
          {insights.length ? (
            <ul className="space-y-3 text-[13px] leading-relaxed text-ink-2">
              {insights.map((t) => (
                <li key={t} className="flex gap-2">
                  <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-ink-3" />
                  {t}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-ink-3">Not enough data in this period.</p>
          )}
        </Card>
      </div>
    </>
  )
}
