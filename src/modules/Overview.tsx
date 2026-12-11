import { useMemo } from 'react'
import { Bot, Clock, Gauge, MessagesSquare, ShieldAlert, Star, UserRound } from 'lucide-react'
import { BRANDS } from '../../shared/types'
import { byBrand, byMonth, filterDaily, pctChange, ptsChange, summariseAgents, teamSummary } from '../../shared/kpi'
import { useData } from '../state/data'
import { useFilters } from '../state/filters'
import { useFilteredAnalytics } from '../lib/useAnalytics'
import { DEF } from '../lib/definitions'
import { fmtDateShort, fmtDate, fmtDuration, fmtInt, fmtMonth, fmtPct } from '../lib/format'
import { Card, PageHeader } from '../components/ui/primitives'
import { KpiCard } from '../components/ui/KpiCard'
import { BarList, BRAND_COLORS, SERIES, TrendChart } from '../components/charts/charts'
import { DataTable } from '../components/ui/DataTable'

export function OverviewPage() {
  const { current: c, prior: p } = useFilteredAnalytics()
  const { dataset } = useData()
  const { range, brands } = useFilters()

  const monthly = useMemo(() => {
    const year = range.to.slice(0, 4)
    return byMonth(filterDaily(dataset.daily, { from: `${year}-01-01`, to: `${year}-12-31` }, brands)).map((m) => ({ ...m, label: fmtMonth(m.month) }))
  }, [dataset, range.to, brands])

  const weeklyTeam = useMemo(() => {
    const keys = [...new Set(c.weeks.map((w) => w.weekStart))].sort()
    return keys.map((k) => {
      const rows = c.weeks.filter((w) => w.weekStart === k)
      const t = teamSummary(rows)
      return { week: k, label: `${fmtDateShort(rows[0].weekStart)}–${fmtDateShort(rows[0].weekEnd)}`, frt: t.frtSec, mrt: t.mrtSec }
    })
  }, [c.weeks])

  const brandRows = byBrand(c.daily, brands.length ? brands : BRANDS)
  const topAgents = summariseAgents(c.weeks).sort((a, b) => (b.chats ?? 0) - (a.chats ?? 0)).slice(0, 5)

  return (
    <>
      <PageHeader title="Overview" description={`Performance for ${fmtDate(range.from)} – ${fmtDate(range.to)}, compared with the previous period of equal length.`} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <KpiCard icon={<MessagesSquare size={14} />} label="Total conversations" value={fmtInt(c.volume.total)} hint={DEF.total} delta={{ value: pctChange(c.volume.total, p.volume.total), unit: 'pct', neutral: true }} />
        <KpiCard icon={<UserRound size={14} />} label="Agent-handled" value={fmtInt(c.volume.agent)} hint={DEF.agent} delta={{ value: pctChange(c.volume.agent, p.volume.agent), unit: 'pct', neutral: true }} />
        <KpiCard icon={<Bot size={14} />} label="Bot-handled" value={fmtInt(c.volume.bot)} hint={DEF.bot} delta={{ value: pctChange(c.volume.bot, p.volume.bot), unit: 'pct', neutral: true }} />
        <KpiCard icon={<Gauge size={14} />} label="Automation rate" value={fmtPct(c.volume.automationRate)} hint={DEF.automation} delta={{ value: ptsChange(c.volume.automationRate, p.volume.automationRate), unit: 'pts' }} />
        <KpiCard icon={<MessagesSquare size={14} />} label="Avg per day" value={fmtInt(c.volume.avgDaily)} hint={DEF.avgDaily} delta={{ value: pctChange(c.volume.avgDaily, p.volume.avgDaily), unit: 'pct', neutral: true }} />
        <KpiCard icon={<Clock size={14} />} label="Avg first response" value={fmtDuration(c.team.frtSec)} hint={DEF.frt} delta={{ value: c.team.frtSec !== null && p.team.frtSec !== null ? c.team.frtSec - p.team.frtSec : null, unit: 'sec', lowerIsBetter: true }} />
        <KpiCard icon={<Clock size={14} />} label="Avg response (MRT)" value={fmtDuration(c.team.mrtSec)} hint={DEF.mrt} delta={{ value: c.team.mrtSec !== null && p.team.mrtSec !== null ? c.team.mrtSec - p.team.mrtSec : null, unit: 'sec', lowerIsBetter: true }} />
        <KpiCard icon={<Clock size={14} />} label="Avg handling time" value={fmtDuration(c.team.ahtSec)} hint={DEF.aht} delta={{ value: c.team.ahtSec !== null && p.team.ahtSec !== null ? c.team.ahtSec - p.team.ahtSec : null, unit: 'sec', lowerIsBetter: true }} />
        <KpiCard icon={<Star size={14} />} label="CSAT (rating rate)" value={fmtPct(c.team.csatRate, 2)} hint={DEF.csat} delta={{ value: ptsChange(c.team.csatRate, p.team.csatRate), unit: 'pts' }} />
        <KpiCard icon={<ShieldAlert size={14} />} label="QA mistakes" value={fmtInt(c.mistakes.length)} hint={DEF.qa} delta={{ value: pctChange(c.mistakes.length, p.mistakes.length), unit: 'pct', lowerIsBetter: true }} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Daily conversation trend" subtitle="Agent-assigned vs bot-only, per day">
          <TrendChart
            data={c.points}
            xKey="date"
            xFormat={fmtDateShort}
            labelFormat={(d) => fmtDate(d)}
            valueFormat={fmtInt}
            series={[
              { key: 'total', label: 'Total', color: SERIES.total },
              { key: 'agent', label: 'Agent', color: SERIES.agent },
              { key: 'bot', label: 'Bot', color: SERIES.bot },
            ]}
          />
        </Card>
        <Card title="Conversations by brand" subtitle="Selected period">
          <BarList items={brandRows.map((b) => ({ label: b.brand, value: b.total, note: fmtPct(b.automationRate, 0) + ' bot', color: BRAND_COLORS[b.brand] }))} format={fmtInt} />
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title={`Monthly volume · ${range.to.slice(0, 4)}`} subtitle="Agent vs bot, all months of the year">
          <TrendChart data={monthly} xKey="label" valueFormat={fmtInt} series={[{ key: 'total', label: 'Total', color: SERIES.total }, { key: 'agent', label: 'Agent', color: SERIES.agent }, { key: 'bot', label: 'Bot', color: SERIES.bot }]} />
        </Card>
        <Card title="Weekly response times" subtitle="Internal CX team, volume-weighted (seconds)">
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
      </div>

      <Card className="mt-4" title="Top agents by volume" subtitle="Weeks within the selected period · Internal CX team">
        <DataTable
          rows={topAgents}
          rowKey={(r) => r.agentId}
          columns={[
            { key: 'name', header: 'Agent', render: (r) => <span className="font-medium text-ink">{r.agentName}</span> },
            { key: 'chats', header: 'Chats', align: 'right', render: (r) => fmtInt(r.chats) },
            { key: 'frt', header: 'FRT', align: 'right', render: (r) => fmtDuration(r.frtSec) },
            { key: 'mrt', header: 'MRT', align: 'right', render: (r) => fmtDuration(r.mrtSec) },
            { key: 'aht', header: 'AHT', align: 'right', render: (r) => fmtDuration(r.ahtSec) },
            { key: 'csat', header: 'CSAT', align: 'right', render: (r) => fmtPct(r.csatRate, 2) },
          ]}
          empty="No complete reporting weeks in this period"
        />
      </Card>
    </>
  )
}
