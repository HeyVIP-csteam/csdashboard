import { useMemo } from 'react'
import { Bot, Gauge, UserRound } from 'lucide-react'
import { BRANDS } from '../../shared/types'
import { byBrand, byMonth, filterDaily, pctChange, ptsChange } from '../../shared/kpi'
import { useData } from '../state/data'
import { useFilters } from '../state/filters'
import { useFilteredAnalytics } from '../lib/useAnalytics'
import { DEF } from '../lib/definitions'
import { fmtDate, fmtDateShort, fmtInt, fmtMonth, fmtPct } from '../lib/format'
import { Card, PageHeader } from '../components/ui/primitives'
import { KpiCard } from '../components/ui/KpiCard'
import { BarList, BRAND_COLORS, SERIES, TrendChart } from '../components/charts/charts'

export function AutomationPage() {
  const { current: c, prior: p } = useFilteredAnalytics()
  const { dataset } = useData()
  const { range, brands } = useFilters()

  const ratePoints = c.points.map((x) => ({ date: x.date, rate: x.automationRate === null ? null : Math.round(x.automationRate * 1000) / 10 }))
  const monthly = useMemo(() => {
    const year = range.to.slice(0, 4)
    return byMonth(filterDaily(dataset.daily, { from: `${year}-01-01`, to: `${year}-12-31` }, brands)).map((m) => ({ label: fmtMonth(m.month), rate: m.automationRate === null ? null : Math.round(m.automationRate * 1000) / 10 }))
  }, [dataset, range.to, brands])
  const brandRows = byBrand(c.daily, brands.length ? brands : BRANDS)

  return (
    <>
      <PageHeader title="Automation" description="How much of the conversation volume the bot handles without an agent." />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <KpiCard icon={<Bot size={14} />} label="Bot-only conversations" value={fmtInt(c.volume.bot)} hint={DEF.bot} delta={{ value: pctChange(c.volume.bot, p.volume.bot), unit: 'pct', neutral: true }} />
        <KpiCard icon={<UserRound size={14} />} label="Agent-assigned" value={fmtInt(c.volume.agent)} hint={DEF.agent} delta={{ value: pctChange(c.volume.agent, p.volume.agent), unit: 'pct', neutral: true }} />
        <KpiCard icon={<Gauge size={14} />} label="Automation rate" value={fmtPct(c.volume.automationRate)} hint={DEF.automation} delta={{ value: ptsChange(c.volume.automationRate, p.volume.automationRate), unit: 'pts' }} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Daily automation rate" subtitle="Bot-only share of conversations, %">
          <TrendChart data={ratePoints} xKey="date" xFormat={fmtDateShort} labelFormat={(d) => fmtDate(d)} valueFormat={(v) => (v === null ? 'N/A' : `${v.toFixed(1)}%`)} axisFormat={(v) => (v === null ? '' : `${v}%`)} series={[{ key: 'rate', label: 'Automation rate', color: SERIES.bot }]} />
        </Card>
        <Card title="Automation rate by brand" subtitle="Selected period">
          <BarList items={brandRows.map((b) => ({ label: b.brand, value: b.automationRate, note: `${fmtInt(b.bot)} bot`, color: BRAND_COLORS[b.brand] }))} format={(v) => fmtPct(v)} />
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" title={`Monthly automation rate · ${range.to.slice(0, 4)}`} subtitle="Bot-only share of each month’s conversations, %">
          <TrendChart data={monthly} xKey="label" valueFormat={(v) => (v === null ? 'N/A' : `${v.toFixed(1)}%`)} axisFormat={(v) => (v === null ? '' : `${v}%`)} series={[{ key: 'rate', label: 'Automation rate', color: SERIES.bot }]} />
        </Card>
        <Card title="Formulas">
          <dl className="space-y-3 text-xs">
            <div>
              <dt className="font-medium text-ink">Automation rate</dt>
              <dd className="mt-0.5 text-ink-2">Bot-only ÷ (Bot-only + Agent-assigned)</dd>
            </div>
            <div className="border-t border-line pt-3">
              <dt className="font-medium text-ink">Not tracked in the source sheets</dt>
              <dd className="mt-0.5 text-ink-2">Bot success/failure rate and bot-to-agent handover rate. They will appear here automatically if those columns are added.</dd>
            </div>
          </dl>
        </Card>
      </div>
    </>
  )
}
