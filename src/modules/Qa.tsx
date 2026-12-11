import { useMemo } from 'react'
import { ExternalLink, ShieldAlert } from 'lucide-react'
import { MISTAKE_TYPES, type QaMistake } from '../../shared/types'
import { countBy, filterDaily, mistakesPerThousand, pctChange, volumeTotals } from '../../shared/kpi'
import { monthOf } from '../../shared/dates'
import { useData } from '../state/data'
import { useFilters } from '../state/filters'
import { useFilteredAnalytics } from '../lib/useAnalytics'
import { DEF } from '../lib/definitions'
import { fmtDate, fmtInt, fmtMonth } from '../lib/format'
import { Card, EmptyState, PageHeader } from '../components/ui/primitives'
import { KpiCard } from '../components/ui/KpiCard'
import { BarList, StackedBars } from '../components/charts/charts'
import { DataTable } from '../components/ui/DataTable'

export function QaPage() {
  const { current: c, prior: p } = useFilteredAnalytics()
  const { dataset } = useData()
  const { range, previous } = useFilters()
  const m = c.mistakes

  const byType = countBy(m, (r) => r.type)
  const byAgent = countBy(m, (r) => r.agentName)
  const topType = [...byType.entries()].sort((a, b) => b[1] - a[1])[0]
  const topAgent = [...byAgent.entries()].sort((a, b) => b[1] - a[1])[0]
  // QA findings cover the Internal team, which handles CX agent chats, so the rate uses CX agent-assigned volume for the same dates.
  const cxAgent = (r: typeof range) => volumeTotals(filterDaily(dataset.daily, r, ['CX'])).agent
  const rate = mistakesPerThousand(m.length, cxAgent(range))
  const prevRate = mistakesPerThousand(p.mistakes.length, cxAgent(previous))

  const monthly = useMemo(() => {
    const year = range.to.slice(0, 4)
    const rows = dataset.mistakes.filter((r) => r.date.startsWith(year))
    const months = [...new Set(rows.map((r) => monthOf(r.date)))].sort()
    return months.map((mo) => ({ label: fmtMonth(mo), count: rows.filter((r) => monthOf(r.date) === mo).length }))
  }, [dataset.mistakes, range.to])

  const agentRows = useMemo(() => {
    return [...byAgent.entries()].map(([name, total]) => {
      const rows = m.filter((r) => r.agentName === name)
      const types = countBy(rows, (r) => r.type)
      return { name, total, types }
    })
  }, [m, byAgent])

  return (
    <>
      <PageHeader title="QA Mistakes" description="Quality findings logged in the Mistake report, by type and by agent." />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard icon={<ShieldAlert size={14} />} label="QA mistakes" value={fmtInt(m.length)} hint={DEF.qa} delta={{ value: pctChange(m.length, p.mistakes.length), unit: 'pct', lowerIsBetter: true }} />
        <KpiCard label="Per 1,000 CX agent chats" value={rate === null ? 'N/A' : rate.toFixed(2)} hint={DEF.qaRate} delta={{ value: pctChange(rate, prevRate), unit: 'pct', lowerIsBetter: true }} />
        <KpiCard label="Most common type" value={topType ? topType[0] : 'N/A'} sub={topType ? `${topType[1]} findings` : undefined} />
        <KpiCard label="Most findings (agent)" value={topAgent ? topAgent[0] : 'N/A'} sub={topAgent ? `${topAgent[1]} findings` : undefined} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card title="By mistake type" subtitle="Selected period">
          {m.length ? <BarList items={MISTAKE_TYPES.map((t) => ({ label: t, value: byType.get(t) ?? 0 })).filter((x) => x.value > 0)} format={fmtInt} color="var(--color-s2)" /> : <EmptyState title="No QA findings in this period" />}
        </Card>
        <Card className="xl:col-span-2" title={`Findings per month · ${range.to.slice(0, 4)}`}>
          <StackedBars data={monthly} xKey="label" valueFormat={fmtInt} series={[{ key: 'count', label: 'QA findings', color: 'var(--color-s2)' }]} />
        </Card>
      </div>

      <Card className="mt-4" title="By agent" subtitle="Counts per mistake type, selected period">
        <DataTable
          dense
          rows={agentRows}
          rowKey={(r) => r.name}
          defaultSort={{ key: 'total', dir: 'desc' }}
          columns={[
            { key: 'name', header: 'Agent', render: (r) => <span className="font-medium text-ink">{r.name}</span>, sortValue: (r) => r.name },
            { key: 'total', header: 'Total', align: 'right', render: (r) => <span className="font-semibold">{r.total}</span>, sortValue: (r) => r.total },
            ...MISTAKE_TYPES.map((t) => ({ key: t, header: t, align: 'right' as const, render: (r: (typeof agentRows)[number]) => <span className={r.types.get(t) ? 'text-ink' : 'text-ink-3'}>{r.types.get(t) ?? 0}</span>, sortValue: (r: (typeof agentRows)[number]) => r.types.get(t) ?? 0 })),
          ]}
          empty="No QA findings in this period"
        />
      </Card>

      <Card className="mt-4" title="Findings log">
        <DataTable<QaMistake>
          rows={m}
          rowKey={(r) => r.id}
          searchable
          searchText={(r) => `${r.agentName} ${r.type} ${r.remark ?? ''} ${r.pic ?? ''}`}
          defaultSort={{ key: 'date', dir: 'desc' }}
          columns={[
            { key: 'date', header: 'Date', render: (r) => fmtDate(r.date), sortValue: (r) => r.date },
            { key: 'agent', header: 'Agent', render: (r) => <span className="font-medium text-ink">{r.agentName}</span>, sortValue: (r) => r.agentName },
            { key: 'type', header: 'Type', render: (r) => r.type, sortValue: (r) => r.type },
            { key: 'remark', header: 'Remark', className: 'max-w-md truncate whitespace-normal', render: (r) => <span className="line-clamp-2 text-ink-2">{r.remark ?? 'N/A'}</span> },
            { key: 'pic', header: 'Logged by', render: (r) => r.pic ?? 'N/A' },
            {
              key: 'chat',
              header: 'Chat',
              render: (r) =>
                r.chatRef?.startsWith('https://') ? (
                  <a href={r.chatRef} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">
                    Open <ExternalLink size={11} />
                  </a>
                ) : (
                  <span className="text-ink-3">{r.chatRef ?? 'N/A'}</span>
                ),
            },
          ]}
          empty="No QA findings in this period"
        />
      </Card>
    </>
  )
}
