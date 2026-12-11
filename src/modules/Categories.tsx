import { useMemo } from 'react'
import { Info } from 'lucide-react'
import { BRANDS, CHAT_CATEGORIES } from '../../shared/types'
import { eachDay, monthOf } from '../../shared/dates'
import { categoriesInMonths, sumNullable } from '../../shared/kpi'
import { useData } from '../state/data'
import { useFilters } from '../state/filters'
import { fmtInt, fmtMonth, fmtMonthProgress, fmtPct } from '../lib/format'
import { Card, EmptyState, PageHeader } from '../components/ui/primitives'
import { KpiCard } from '../components/ui/KpiCard'
import { BarList, TrendChart } from '../components/charts/charts'
import { DataTable } from '../components/ui/DataTable'

const CAT_COLORS = ['var(--color-s1)', 'var(--color-s2)', 'var(--color-s3)', 'var(--color-s4)', 'var(--color-s5)']

export function CategoriesPage() {
  const { dataset, latestDate } = useData()
  const { range, brands } = useFilters()
  const months = useMemo(() => new Set(eachDay(range).map(monthOf)), [range])
  const brandList = brands.length ? brands : [...BRANDS]
  const rows = categoriesInMonths(dataset.categories, months).filter((r) => brandList.includes(r.brand))

  const totals = CHAT_CATEGORIES.map((cat) => ({ cat, value: sumNullable(rows.filter((r) => r.category === cat).map((r) => r.count)) }))
  const grand = sumNullable(totals.map((t) => t.value))
  const top = [...totals].sort((a, b) => (b.value ?? 0) - (a.value ?? 0))[0]

  const year = range.to.slice(0, 4)
  const monthly = useMemo(() => {
    const yr = dataset.categories.filter((r) => r.month.startsWith(year) && brandList.includes(r.brand))
    const ms = [...new Set(yr.map((r) => r.month))].sort()
    return ms.map((m) => {
      const o: Record<string, string | number | null> = { label: fmtMonthProgress(m, latestDate) }
      for (const cat of CHAT_CATEGORIES) o[cat] = sumNullable(yr.filter((r) => r.month === m && r.category === cat).map((r) => r.count))
      return o
    })
  }, [dataset.categories, year, brandList, latestDate])

  const brandTable = brandList.map((brand) => {
    const br = rows.filter((r) => r.brand === brand)
    const tot = sumNullable(br.map((r) => r.count))
    const o: { brand: string; total: number | null; shares: Record<string, number | null> } = { brand, total: tot, shares: {} }
    for (const cat of CHAT_CATEGORIES) {
      const v = sumNullable(br.filter((r) => r.category === cat).map((r) => r.count))
      o.shares[cat] = v !== null && tot ? v / tot : null
    }
    return o
  })

  const monthLabel = [...months].sort().map((m) => fmtMonth(m, 'long')).join(', ')

  return (
    <>
      <PageHeader title="Chat Categories" description="What customers contact us about, by brand." />
      <div className="mb-4 flex items-start gap-2 rounded-lg border border-line bg-surface px-4 py-3 text-xs text-ink-2">
        <Info size={14} className="mt-0.5 shrink-0 text-accent" />
        Categories are recorded per month, so this page covers every month the selected dates touch: {monthLabel}.
      </div>

      {rows.length === 0 ? (
        <EmptyState title="No category data for these months" />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <KpiCard label="Categorised chats" value={fmtInt(grand)} />
            <KpiCard label="Top category" value={top?.value ? top.cat : 'N/A'} sub={top?.value && grand ? `${fmtPct(top.value / grand)} of categorised chats` : undefined} />
            <KpiCard label="Months covered" value={String(months.size)} sub={monthLabel} />
          </div>

          <div className="mt-4 grid gap-4 xl:grid-cols-3">
            <Card title="Share by category">
              <BarList items={totals.map((t, i) => ({ label: t.cat, value: t.value, note: t.value && grand ? fmtPct(t.value / grand) : undefined, color: CAT_COLORS[i] }))} format={fmtInt} />
            </Card>
            <Card className="xl:col-span-2" title={`Categories per month · ${year}`} subtitle="* month still in progress">
              <TrendChart data={monthly} xKey="label" valueFormat={fmtInt} series={CHAT_CATEGORIES.map((cat, i) => ({ key: cat, label: cat, color: CAT_COLORS[i] }))} />
            </Card>
          </div>

          <Card className="mt-4" title="Category mix by brand" subtitle="Share of each brand’s categorised chats">
            <DataTable
              dense
              rows={brandTable}
              rowKey={(r) => r.brand}
              columns={[
                { key: 'brand', header: 'Brand', render: (r) => <span className="font-medium text-ink">{r.brand}</span> },
                { key: 'total', header: 'Total', align: 'right', render: (r) => fmtInt(r.total), sortValue: (r) => r.total },
                ...CHAT_CATEGORIES.map((cat) => ({ key: cat, header: cat, align: 'right' as const, render: (r: (typeof brandTable)[number]) => fmtPct(r.shares[cat]), sortValue: (r: (typeof brandTable)[number]) => r.shares[cat] })),
              ]}
            />
          </Card>
        </>
      )}
    </>
  )
}
