import { useMemo } from 'react'
import { Bot, Gauge, Timer, UserRound } from 'lucide-react'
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
    return byMonth(filterDaily(dataset.daily, { from: `${year}-01-01`, to: `${year}-12-31` }, brands)).map((m) => ({ ...m, label: fmtMonth(m.month) }))
  }, [dataset, range.to, brands])
  const brandRows = byBrand(c.daily, brands.length ? brands : BRANDS)

  const savedHours = c.volume.bot !== null && c.team.ahtSec !== null ? (c.volume.bot * c.team.ahtSec) / 3600 : null

  return (
    <>
      <PageHeader title="Automation" description="How much of the conversation volume the bot handles without an agent." />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard icon={<Bot size={14} />} label="Bot-only conversations" value={fmtInt(c.volume.bot)} hint={DEF.bot} delta={{ value: pctChange(c.volume.bot, p.volume.bot), unit: 'pct', neutral: true }} />
        <KpiCard icon={<UserRound size={14} />} label="Agent-assigned" value={fmtInt(c.volume.agent)} hint={DEF.agent} delta={{ value: pctChange(c.volume.agent, p.volume.agent), unit: 'pct', neutral: true }} />
        <KpiCard icon={<Gauge size={14} />} label="Automation rate" value={fmtPct(c.volume.automationRate)} hint={DEF.automation} delta={{ value: ptsChange(c.volume.automationRate, p.volume.automationRate), unit: 'pts' }} />
        <KpiCard
          icon={<Timer size={14} />}
          label="Est. agent time saved"
          value={savedHours === null ? 'N/A' : `${fmtInt(savedHours)} h`}
          hint="Estimate: bot-only chats × the Internal team’s volume-weighted average handling time for the same weeks. Assumes each bot-only chat would otherwise have needed a full agent handling time."
          sub="Estimate · see formula"
        />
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
        <Card className="xl:col-span-2" title={`Bot vs agent by month · ${range.to.slice(0, 4)}`}>
          <TrendChart data={monthly} xKey="label" valueFormat={fmtInt} series={[{ key: 'total', label: 'Total', color: SERIES.total }, { key: 'agent', label: 'Agent', color: SERIES.agent }, { key: 'bot', label: 'Bot', color: SERIES.bot }]} />
        </Card>
        <Card title="Formulas">
          <dl className="space-y-3 text-xs">
            <div>
              <dt className="font-medium text-ink">Automation rate</dt>
              <dd className="mt-0.5 text-ink-2">Bot-only ÷ (Bot-only + Agent-assigned)</dd>
            </div>
            <div>
              <dt className="font-medium text-ink">Estimated time saved</dt>
              <dd className="mt-0.5 text-ink-2">Bot-only chats × team AHT (volume-weighted) ÷ 3600</dd>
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
