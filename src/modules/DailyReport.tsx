import { Fragment, useMemo, useState } from 'react'
import clsx from 'clsx'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { addDays, eachDay, monthEnd, monthOf, monthStart, WEEKDAYS, weekdayIndex } from '../../shared/dates'
import { BRANDS, type Brand, type DailyVolume } from '../../shared/types'
import { byBrand, pctChange, ptsChange, sumNullable } from '../../shared/kpi'
import { useData } from '../state/data'
import { useRangeAnalytics } from '../lib/useAnalytics'
import { DEF } from '../lib/definitions'
import { fmtDate, fmtDateShort, fmtInt, fmtMonth, fmtPct } from '../lib/format'
import { Badge, Button, Card, PageHeader } from '../components/ui/primitives'
import { DateRangePicker, buildDayPresets, useToday } from '../components/ui/DateRangePicker'
import { DeltaChip, KpiCard } from '../components/ui/KpiCard'
import { DataTable } from '../components/ui/DataTable'
import { BRAND_COLORS, SERIES, TrendChart } from '../components/charts/charts'

/**
 * Daily Report — daily conversation volume only (source: Weekly & monthly chat
 * report). Weekly agent metrics belong on Agent Performance, QA on QA Mistakes.
 */

/** Day-by-day breakdown for one month: agent-assigned and bot-only per brand, like the source sheet. */
function DailyBreakdown({ month, rows, selected, latestDate, onSelect }: { month: string; rows: DailyVolume[]; selected: string; latestDate: string; onSelect: (d: string) => void }) {
  const days = eachDay({ from: monthStart(month), to: monthEnd(month) < latestDate ? monthEnd(month) : latestDate })
  const cell = (date: string, brand: Brand, key: 'agent' | 'bot') => rows.find((r) => r.date === date && r.brand === brand)?.[key] ?? null
  const colTotal = (brand: Brand, key: 'agent' | 'bot') => sumNullable(rows.filter((r) => r.brand === brand).map((r) => r[key]))
  const dayTotal = (date: string, key: 'agent' | 'bot') => sumNullable(rows.filter((r) => r.date === date).map((r) => r[key]))
  const num = (v: number | null) => <span className={v === null ? 'text-ink-3' : undefined}>{v === null ? '–' : fmtInt(v)}</span>

  return (
    <div className="max-h-[560px] overflow-auto rounded-lg border border-line">
      <table className="w-full border-separate border-spacing-0 text-[12px] tabular">
        <thead className="sticky top-0 z-10 bg-surface">
          <tr>
            <th rowSpan={2} className="sticky left-0 z-20 border-b border-r border-line bg-surface px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-ink-3">
              Date
            </th>
            <th colSpan={BRANDS.length + 1} className="border-b border-r border-line px-3 py-1.5 text-center text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--color-s1)' }}>
              Chat assigned to agent
            </th>
            <th colSpan={BRANDS.length + 1} className="border-b border-line px-3 py-1.5 text-center text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--color-s2)' }}>
              Bot only (not assigned to agent)
            </th>
          </tr>
          <tr>
            {(['agent', 'bot'] as const).map((k) => (
              <Fragment key={k}>
                {BRANDS.map((b) => (
                  <th key={k + b} className="border-b border-line px-3 py-1.5 text-right text-[11px] font-semibold text-ink-2">
                    {b}
                  </th>
                ))}
                <th key={k + 'total'} className={clsx('border-b border-line px-3 py-1.5 text-right text-[11px] font-semibold text-ink', k === 'agent' && 'border-r')}>
                  Total
                </th>
              </Fragment>
            ))}
          </tr>
        </thead>
        <tbody>
          {days.map((date) => (
            <tr key={date} onClick={() => onSelect(date)} className={clsx('cursor-pointer', date === selected ? 'bg-accent-soft' : 'hover:bg-canvas/70')}>
              <td className={clsx('sticky left-0 border-b border-r border-line px-3 py-1.5 font-medium whitespace-nowrap', date === selected ? 'bg-accent-soft text-accent' : 'bg-surface text-ink')}>
                {fmtDate(date, { day: '2-digit', month: 'short' })} <span className="font-normal text-ink-3">{WEEKDAYS[weekdayIndex(date)]}</span>
              </td>
              {(['agent', 'bot'] as const).map((k) => (
                <Fragment key={k}>
                  {BRANDS.map((b) => (
                    <td key={k + b} className="border-b border-line px-3 py-1.5 text-right text-ink-2">
                      {num(cell(date, b, k))}
                    </td>
                  ))}
                  <td key={k + 'total'} className={clsx('border-b border-line px-3 py-1.5 text-right font-semibold text-ink', k === 'agent' && 'border-r')}>
                    {num(dayTotal(date, k))}
                  </td>
                </Fragment>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot className="sticky bottom-0 bg-canvas">
          <tr>
            <td className="sticky left-0 border-r border-t border-line bg-canvas px-3 py-2 font-semibold text-ink">{fmtMonth(month)} total</td>
            {(['agent', 'bot'] as const).map((k) => (
              <Fragment key={k}>
                {BRANDS.map((b) => (
                  <td key={k + b} className="border-t border-line px-3 py-2 text-right font-semibold text-ink">
                    {num(colTotal(b, k))}
                  </td>
                ))}
                <td key={k + 'total'} className={clsx('border-t border-line px-3 py-2 text-right font-bold text-ink', k === 'agent' && 'border-r')}>
                  {num(sumNullable(BRANDS.map((b) => colTotal(b, k))))}
                </td>
              </Fragment>
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

export function DailyReportPage() {
  const { latestDate, earliestDate, dataset } = useData()
  const today = useToday()
  const dayPresets = useMemo(() => buildDayPresets(today, latestDate), [today, latestDate])
  const [date, setDateState] = useState(latestDate)
  const [dayPreset, setDayPreset] = useState<string | null>(() => dayPresets.find((p) => p.range.from === latestDate)?.id ?? 'custom')
  const setDate = (d: string) => {
    setDateState(d)
    setDayPreset(dayPresets.find((p) => p.range.from === d)?.id ?? 'custom')
  }

  const day = useMemo(() => ({ from: date, to: date }), [date])
  const prevDay = useMemo(() => ({ from: addDays(date, -1), to: addDays(date, -1) }), [date])
  const lastWeek = useMemo(() => ({ from: addDays(date, -7), to: addDays(date, -7) }), [date])
  const trailing = useMemo(() => ({ from: addDays(date, -13), to: date }), [date])

  const d = useRangeAnalytics(day, true)
  const pd = useRangeAnalytics(prevDay, true)
  const lw = useRangeAnalytics(lastWeek, true)
  const tr = useRangeAnalytics(trailing, true)

  const month = monthOf(date)
  const monthRows = useMemo(() => dataset.daily.filter((r) => monthOf(r.date) === month), [dataset.daily, month])

  const wd = WEEKDAYS[weekdayIndex(date)]
  const brandRows = useMemo(() => {
    const today = byBrand(d.daily, BRANDS)
    const prev = byBrand(pd.daily, BRANDS)
    const week = byBrand(lw.daily, BRANDS)
    return today.map((b) => ({ ...b, prevTotal: prev.find((x) => x.brand === b.brand)?.total ?? null, weekTotal: week.find((x) => x.brand === b.brand)?.total ?? null }))
  }, [d.daily, pd.daily, lw.daily])
  const hasData = d.volume.total !== null

  const compare = (cur: number | null, prev: number | null, wk: number | null, rate = false) => (
    <div className="flex flex-col gap-0.5">
      <DeltaChip delta={{ value: rate ? ptsChange(cur, prev) : pctChange(cur, prev), unit: rate ? 'pts' : 'pct', neutral: !rate }} label="vs previous day" />
      <DeltaChip delta={{ value: rate ? ptsChange(cur, wk) : pctChange(cur, wk), unit: rate ? 'pts' : 'pct', neutral: !rate }} label={`vs last ${wd}`} />
    </div>
  )

  return (
    <>
      <PageHeader
        title="Daily Report"
        description="Conversation volume for one day, compared with the previous day and the same weekday last week."
        actions={
          <div className="flex items-center gap-1">
            <Button variant="ghost" aria-label="Previous day" disabled={date <= earliestDate} onClick={() => setDate(addDays(date, -1))}>
              <ChevronLeft size={16} />
            </Button>
            <DateRangePicker
              mode="single"
              value={{ from: date, to: date }}
              presetId={dayPreset}
              presets={dayPresets}
              min={earliestDate}
              max={today}
              today={today}
              onApply={(r, id) => {
                setDate(r.from)
                setDayPreset(id)
              }}
            />
            <Button variant="ghost" aria-label="Next day" disabled={date >= today} onClick={() => setDate(addDays(date, 1))}>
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
        <Card className="xl:col-span-3" title="Last 14 days" subtitle={`Daily conversations ending ${fmtDate(date)}`}>
          <TrendChart
            data={tr.points}
            xKey="date"
            xFormat={fmtDateShort}
            labelFormat={(x) => fmtDate(x, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
            valueFormat={fmtInt}
            series={[
              { key: 'total', label: 'Total', color: SERIES.total },
              { key: 'agent', label: 'Agent', color: SERIES.agent },
              { key: 'bot', label: 'Bot', color: SERIES.bot },
            ]}
          />
        </Card>
        <Card className="xl:col-span-2" title="By brand" subtitle={`${fmtDate(date)} vs previous day`}>
          <DataTable
            dense
            rows={brandRows}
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
              { key: 'prev', header: 'vs prev', align: 'right', render: (r) => <DeltaChip delta={{ value: pctChange(r.total, r.prevTotal), unit: 'pct', neutral: true }} label="" /> },
            ]}
          />
        </Card>
      </div>

      <Card className="mt-4" title={`Daily breakdown · ${fmtMonth(month, 'long')}`} subtitle="Every day of the month by brand · click a row to open that day · – means no data recorded">
        <DailyBreakdown month={month} rows={monthRows} selected={date} latestDate={today} onSelect={setDate} />
      </Card>
    </>
  )
}
