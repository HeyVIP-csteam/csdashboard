import { useMemo, type ReactNode } from 'react'
import { Bot, Clock, Gauge, MessagesSquare, ShieldAlert, Star, UserRound } from 'lucide-react'
import { BRANDS } from '../../shared/types'
import { byBrand, monthlyDailyAverage, countBy, filterDaily, pctChange, ptsChange, teamSummary } from '../../shared/kpi'
import { useData } from '../state/data'
import { useFilters } from '../state/filters'
import { useFilteredAnalytics } from '../lib/useAnalytics'
import { DEF } from '../lib/definitions'
import { fmtDate, fmtDateShort, fmtDuration, fmtInt, fmtMonth, fmtPct } from '../lib/format'
import { Card } from '../components/ui/primitives'
import { KpiCard } from '../components/ui/KpiCard'
import { BarList, BRAND_COLORS, SERIES, TrendChart } from '../components/charts/charts'

/** A clearly separated block for one kind of data. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10 first:mt-0">
      <h2 className="mb-3 border-b border-line pb-2 text-[15px] font-semibold text-ink">{title}</h2>
      {children}
    </section>
  )
}

export function OverviewPage() {
  const { current: c, prior: p } = useFilteredAnalytics()
  const { dataset } = useData()
  const { range, brands, team } = useFilters()
  const year = range.to.slice(0, 4)

  const monthly = useMemo(
    () => monthlyDailyAverage(filterDaily(dataset.daily, { from: `${year}-01-01`, to: `${year}-12-31` }, brands)).map((m) => ({ ...m, label: fmtMonth(m.month) })),
    [dataset, year, brands],
  )

  const weeklyTeam = useMemo(() => {
    const keys = [...new Set(c.weeks.map((w) => w.weekStart))].sort()
    return keys.map((k) => {
      const rows = c.weeks.filter((w) => w.weekStart === k)
      const t = teamSummary(rows)
      return { label: `${fmtDateShort(rows[0].weekStart)}–${fmtDateShort(rows[0].weekEnd)}`, frt: t.frtSec, mrt: t.mrtSec }
    })
  }, [c.weeks])

  const brandRows = byBrand(c.daily, brands.length ? brands : BRANDS)
  const topType = [...countBy(c.mistakes, (r) => r.type).entries()].sort((a, b) => b[1] - a[1])[0]
  const secDelta = (a: number | null, b: number | null) => (a !== null && b !== null ? a - b : null)

  return (
    <>

      <Section title="Conversation volume">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          <KpiCard icon={<MessagesSquare size={14} />} to="/daily" label="Total conversations" value={fmtInt(c.volume.total)} hint={DEF.total} delta={{ value: pctChange(c.volume.total, p.volume.total), unit: 'pct', neutral: true }} />
          <KpiCard icon={<UserRound size={14} />} to="/daily" label="Agent-handled" value={fmtInt(c.volume.agent)} hint={DEF.agent} delta={{ value: pctChange(c.volume.agent, p.volume.agent), unit: 'pct', neutral: true }} />
          <KpiCard icon={<Bot size={14} />} to="/automation" label="Bot-handled" value={fmtInt(c.volume.bot)} hint={DEF.bot} delta={{ value: pctChange(c.volume.bot, p.volume.bot), unit: 'pct', neutral: true }} />
          <KpiCard icon={<Gauge size={14} />} to="/automation" label="Containment rate" value={fmtPct(c.volume.automationRate)} hint={DEF.automation} delta={{ value: ptsChange(c.volume.automationRate, p.volume.automationRate), unit: 'pts' }} />
          <KpiCard icon={<MessagesSquare size={14} />} to="/peaks" label="Avg per day" value={fmtInt(c.volume.avgDaily)} hint={DEF.avgDaily} delta={{ value: pctChange(c.volume.avgDaily, p.volume.avgDaily), unit: 'pct', neutral: true }} />
        </div>
        <div className="mt-4 grid gap-4 xl:grid-cols-3">
          <Card className="xl:col-span-2" title="Daily conversations">
            <TrendChart
              data={c.points}
              xKey="date"
              xFormat={fmtDateShort}
              labelFormat={(d) => fmtDate(d, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
              valueFormat={fmtInt}
              series={[
                { key: 'total', label: 'Total', color: SERIES.total },
                { key: 'agent', label: 'Agent', color: SERIES.agent },
                { key: 'bot', label: 'Bot', color: SERIES.bot },
              ]}
            />
          </Card>
          <Card title="By brand">
            <BarList items={brandRows.map((b) => ({ label: b.brand, value: b.total, note: `${fmtPct(b.automationRate, 0)} bot`, color: BRAND_COLORS[b.brand] }))} format={fmtInt} />
          </Card>
        </div>
        <Card className="mt-4" title={`Monthly conversations · ${year} · avg per day`} hint="Average per day in each month, so a month still in progress compares fairly with full months.">
          <TrendChart
            data={monthly}
            xKey="label"
            valueFormat={fmtInt}
            series={[
              { key: 'total', label: 'Total', color: SERIES.total },
              { key: 'agent', label: 'Agent', color: SERIES.agent },
              { key: 'bot', label: 'Bot', color: SERIES.bot },
            ]}
          />
        </Card>
      </Section>

      <Section title={team === 'all' ? 'SLA performance' : `SLA performance · ${team}`}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <KpiCard icon={<Clock size={14} />} to="/sla" label="Avg first response" value={fmtDuration(c.team.frtSec)} hint={DEF.frt} delta={{ value: secDelta(c.team.frtSec, p.team.frtSec), unit: 'sec', lowerIsBetter: true }} />
          <KpiCard icon={<Clock size={14} />} to="/sla" label="Avg response (MRT)" value={fmtDuration(c.team.mrtSec)} hint={DEF.mrt} delta={{ value: secDelta(c.team.mrtSec, p.team.mrtSec), unit: 'sec', lowerIsBetter: true }} />
          <KpiCard icon={<Clock size={14} />} to="/sla" label="Avg handling time" value={fmtDuration(c.team.ahtSec)} hint={DEF.aht} delta={{ value: secDelta(c.team.ahtSec, p.team.ahtSec), unit: 'sec', lowerIsBetter: true }} />
          <KpiCard icon={<Star size={14} />} to="/sla" label="CSAT (rating rate)" value={fmtPct(c.team.csatRate, 2)} hint={DEF.csat} delta={{ value: ptsChange(c.team.csatRate, p.team.csatRate), unit: 'pts' }} />
        </div>
        <Card className="mt-4" title="Weekly response times" hint="Team average per reporting week, weighted by chats.">
          <TrendChart
            data={weeklyTeam}
            xKey="label"
            valueFormat={fmtDuration}
            axisFormat={(v) => (v === null ? '' : `${v}s`)}
            series={[
              { key: 'frt', label: 'FRT', color: 'var(--color-s1)' },
              { key: 'mrt', label: 'MRT', color: 'var(--color-s3)' },
            ]}
          />
        </Card>
      </Section>

      <Section title="Quality">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <KpiCard icon={<ShieldAlert size={14} />} to="/qa" label="QA mistakes" value={fmtInt(c.mistakes.length)} hint={DEF.qa} delta={{ value: pctChange(c.mistakes.length, p.mistakes.length), unit: 'pct', lowerIsBetter: true }} />
          <KpiCard to="/qa" label="Most common type" value={topType ? topType[0] : 'N/A'} sub={topType ? `${topType[1]} of ${c.mistakes.length} findings` : undefined} />
        </div>
      </Section>
    </>
  )
}
