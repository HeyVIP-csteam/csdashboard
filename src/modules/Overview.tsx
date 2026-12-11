import { useMemo, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Bot, Clock, Gauge, MessagesSquare, ShieldAlert, Star, UserRound } from 'lucide-react'
import { BRANDS } from '../../shared/types'
import { byBrand, monthlyDailyAverage, countBy, filterDaily, pctChange, ptsChange, teamSummary } from '../../shared/kpi'
import { useData } from '../state/data'
import { useFilters } from '../state/filters'
import { useFilteredAnalytics } from '../lib/useAnalytics'
import { DEF } from '../lib/definitions'
import { fmtDate, fmtDateShort, fmtDuration, fmtInt, fmtMonth, fmtPct } from '../lib/format'
import { Card, PageHeader } from '../components/ui/primitives'
import { KpiCard } from '../components/ui/KpiCard'
import { BarList, BRAND_COLORS, SERIES, TrendChart } from '../components/charts/charts'

/** A clearly separated block for one kind of data, naming its source and linking to its page. */
function Section({ title, source, to, linkLabel, children }: { title: string; source: string; to: string; linkLabel: string; children: ReactNode }) {
  return (
    <section className="mt-10 first:mt-0">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2 border-b border-line pb-2">
        <div>
          <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
          <p className="text-xs text-ink-3">{source}</p>
        </div>
        <Link to={to} className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">
          {linkLabel} <ArrowRight size={12} />
        </Link>
      </div>
      {children}
    </section>
  )
}

export function OverviewPage() {
  const { current: c, prior: p } = useFilteredAnalytics()
  const { dataset } = useData()
  const { range, brands } = useFilters()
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
      <PageHeader title="Overview" description={`${fmtDate(range.from)} – ${fmtDate(range.to)}, compared with the previous period of equal length.`} />

      <Section title="Conversation volume" source="Daily data · Weekly & monthly chat report · brand filter applies" to="/daily" linkLabel="Daily Report">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          <KpiCard icon={<MessagesSquare size={14} />} label="Total conversations" value={fmtInt(c.volume.total)} hint={DEF.total} delta={{ value: pctChange(c.volume.total, p.volume.total), unit: 'pct', neutral: true }} />
          <KpiCard icon={<UserRound size={14} />} label="Agent-handled" value={fmtInt(c.volume.agent)} hint={DEF.agent} delta={{ value: pctChange(c.volume.agent, p.volume.agent), unit: 'pct', neutral: true }} />
          <KpiCard icon={<Bot size={14} />} label="Bot-handled" value={fmtInt(c.volume.bot)} hint={DEF.bot} delta={{ value: pctChange(c.volume.bot, p.volume.bot), unit: 'pct', neutral: true }} />
          <KpiCard icon={<Gauge size={14} />} label="Automation rate" value={fmtPct(c.volume.automationRate)} hint={DEF.automation} delta={{ value: ptsChange(c.volume.automationRate, p.volume.automationRate), unit: 'pts' }} />
          <KpiCard icon={<MessagesSquare size={14} />} label="Avg per day" value={fmtInt(c.volume.avgDaily)} hint={DEF.avgDaily} delta={{ value: pctChange(c.volume.avgDaily, p.volume.avgDaily), unit: 'pct', neutral: true }} />
        </div>
        <div className="mt-4 grid gap-4 xl:grid-cols-3">
          <Card className="xl:col-span-2" title="Daily conversations" subtitle="Selected period">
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
          <Card title="By brand" subtitle="Selected period">
            <BarList items={brandRows.map((b) => ({ label: b.brand, value: b.total, note: `${fmtPct(b.automationRate, 0)} bot`, color: BRAND_COLORS[b.brand] }))} format={fmtInt} />
          </Card>
        </div>
        <Card className="mt-4" title={`Monthly conversations · ${year}`} subtitle="Average per day in each month, so the current partial month compares fairly">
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

      <Section title="Agent performance" source="Weekly data · Skill report · Internal CX team · reporting weeks inside the selected period" to="/agents" linkLabel="Agent Performance">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <KpiCard icon={<Clock size={14} />} label="Avg first response" value={fmtDuration(c.team.frtSec)} hint={DEF.frt} delta={{ value: secDelta(c.team.frtSec, p.team.frtSec), unit: 'sec', lowerIsBetter: true }} />
          <KpiCard icon={<Clock size={14} />} label="Avg response (MRT)" value={fmtDuration(c.team.mrtSec)} hint={DEF.mrt} delta={{ value: secDelta(c.team.mrtSec, p.team.mrtSec), unit: 'sec', lowerIsBetter: true }} />
          <KpiCard icon={<Clock size={14} />} label="Avg handling time" value={fmtDuration(c.team.ahtSec)} hint={DEF.aht} delta={{ value: secDelta(c.team.ahtSec, p.team.ahtSec), unit: 'sec', lowerIsBetter: true }} />
          <KpiCard icon={<Star size={14} />} label="CSAT (rating rate)" value={fmtPct(c.team.csatRate, 2)} hint={DEF.csat} delta={{ value: ptsChange(c.team.csatRate, p.team.csatRate), unit: 'pts' }} />
        </div>
        <Card className="mt-4" title="Weekly response times" subtitle="Team average per reporting week, weighted by chats">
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

      <Section title="Quality" source="QA findings · Mistake report" to="/qa" linkLabel="QA Mistakes">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <KpiCard icon={<ShieldAlert size={14} />} label="QA mistakes" value={fmtInt(c.mistakes.length)} hint={DEF.qa} delta={{ value: pctChange(c.mistakes.length, p.mistakes.length), unit: 'pct', lowerIsBetter: true }} />
          <KpiCard label="Most common type" value={topType ? topType[0] : 'N/A'} sub={topType ? `${topType[1]} of ${c.mistakes.length} findings` : undefined} />
        </div>
      </Section>
    </>
  )
}
