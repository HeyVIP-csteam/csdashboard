import { useMemo, useState } from 'react'
import clsx from 'clsx'
import { pctChange, ptsChange, summariseAgents, teamSummary, type AgentSummary } from '../../shared/kpi'
import { useData } from '../state/data'
import { useFilteredAnalytics } from '../lib/useAnalytics'
import { DEF } from '../lib/definitions'
import { fmtDate, fmtDateShort, fmtDuration, fmtInt, fmtPct } from '../lib/format'
import { Card, EmptyState, PageHeader } from '../components/ui/primitives'
import { KpiCard } from '../components/ui/KpiCard'
import { DataTable } from '../components/ui/DataTable'
import { TrendChart } from '../components/charts/charts'

/** Shows how an agent compares with the team: text + arrow, never colour alone. */
function VsTeam({ value, team, lowerIsBetter, format }: { value: number | null; team: number | null; lowerIsBetter?: boolean; format: (v: number | null) => string }) {
  if (value === null) return <span className="text-ink-3">N/A</span>
  if (team === null) return <span>{format(value)}</span>
  const better = lowerIsBetter ? value < team : value > team
  const same = Math.abs(value - team) / (team || 1) < 0.05
  return (
    <span className="inline-flex items-center justify-end gap-1.5">
      {format(value)}
      <span className={clsx('text-[10px] font-medium', same ? 'text-ink-3' : better ? 'text-good' : 'text-bad')} title="Compared with team average">
        {same ? '≈ avg' : better ? '▲ better' : '▼ worse'}
      </span>
    </span>
  )
}

export function AgentsPage() {
  const { current: c, prior: p } = useFilteredAnalytics()
  const { dataset } = useData()
  const agents = useMemo(() => summariseAgents(c.weeks), [c.weeks])
  const [selected, setSelected] = useState<string | null>(null)
  const sel = agents.find((a) => a.agentId === selected) ?? null

  const trend = useMemo(() => {
    if (!sel) return []
    return dataset.agentWeekly
      .filter((w) => w.agentId === sel.agentId)
      .sort((a, b) => a.weekStart.localeCompare(b.weekStart))
      .slice(-16)
      .map((w) => ({ label: `${fmtDateShort(w.weekStart)}`, frt: w.frtSec, mrt: w.mrtSec, chats: w.chats }))
  }, [sel, dataset.agentWeekly])

  const t = c.team
  const pt = p.team
  const weeksLabel = c.weeks.length ? `${fmtDate(c.weeks.reduce((a, b) => (a.weekStart < b.weekStart ? a : b)).weekStart)} – ${fmtDate(c.weeks.reduce((a, b) => (a.weekEnd > b.weekEnd ? a : b)).weekEnd)}` : 'no weeks'

  return (
    <>
      <PageHeader title="Agent Performance" description={`Internal CX team, reporting weeks ${weeksLabel}. Metrics are weekly and volume-weighted across weeks.`} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiCard label="Agent chats" value={fmtInt(t.chats)} delta={{ value: pctChange(t.chats, pt.chats), unit: 'pct', neutral: true }} />
        <KpiCard label="Avg first response" value={fmtDuration(t.frtSec)} hint={DEF.frt} delta={{ value: t.frtSec !== null && pt.frtSec !== null ? t.frtSec - pt.frtSec : null, unit: 'sec', lowerIsBetter: true }} />
        <KpiCard label="Avg response (MRT)" value={fmtDuration(t.mrtSec)} hint={DEF.mrt} delta={{ value: t.mrtSec !== null && pt.mrtSec !== null ? t.mrtSec - pt.mrtSec : null, unit: 'sec', lowerIsBetter: true }} />
        <KpiCard label="Avg handling time" value={fmtDuration(t.ahtSec)} hint={DEF.aht} delta={{ value: t.ahtSec !== null && pt.ahtSec !== null ? t.ahtSec - pt.ahtSec : null, unit: 'sec', lowerIsBetter: true }} />
        <KpiCard label="CSAT (rating rate)" value={fmtPct(t.csatRate, 2)} hint={DEF.csat} delta={{ value: ptsChange(t.csatRate, pt.csatRate), unit: 'pts' }} />
      </div>

      <Card className="mt-4" title="All agents" subtitle="Click an agent’s name to see their weekly trend · ▲/▼ compares with the team average (±5% shown as ≈)">
        <DataTable<AgentSummary>
          rows={agents}
          rowKey={(r) => r.agentId}
          searchable
          searchText={(r) => `${r.agentId} ${r.agentName}`}
          defaultSort={{ key: 'chats', dir: 'desc' }}
          columns={[
            { key: 'id', header: 'ID', render: (r) => <span className="text-ink-3">{r.agentId}</span>, sortValue: (r) => r.agentId },
            {
              key: 'name',
              header: 'Agent',
              sortValue: (r) => r.agentName,
              render: (r) => (
                <button className={clsx('font-medium hover:text-accent', selected === r.agentId ? 'text-accent' : 'text-ink')} onClick={() => setSelected(r.agentId === selected ? null : r.agentId)}>
                  {r.agentName}
                </button>
              ),
            },
            { key: 'weeks', header: 'Active wks', align: 'right', render: (r) => r.weeksActive, sortValue: (r) => r.weeksActive },
            { key: 'chats', header: 'Chats', align: 'right', render: (r) => fmtInt(r.chats), sortValue: (r) => r.chats },
            { key: 'frt', header: 'FRT', align: 'right', render: (r) => <VsTeam value={r.frtSec} team={t.frtSec} lowerIsBetter format={fmtDuration} />, sortValue: (r) => r.frtSec },
            { key: 'mrt', header: 'MRT', align: 'right', render: (r) => <VsTeam value={r.mrtSec} team={t.mrtSec} lowerIsBetter format={fmtDuration} />, sortValue: (r) => r.mrtSec },
            { key: 'aht', header: 'AHT', align: 'right', render: (r) => <VsTeam value={r.ahtSec} team={t.ahtSec} lowerIsBetter format={fmtDuration} />, sortValue: (r) => r.ahtSec },
            { key: 'csat', header: 'CSAT', align: 'right', render: (r) => <VsTeam value={r.csatRate} team={t.csatRate} format={(v) => fmtPct(v, 2)} />, sortValue: (r) => r.csatRate },
          ]}
          empty="No complete reporting weeks in this period — widen the date range."
        />
      </Card>

      <Card className="mt-4" title={sel ? `${sel.agentName} — last 16 reporting weeks` : 'Agent trend'} subtitle={sel ? `Team average for the selected period: FRT ${fmtDuration(teamSummary(c.weeks).frtSec)}, MRT ${fmtDuration(t.mrtSec)}` : undefined}>
        {sel ? (
          <TrendChart data={trend} xKey="label" valueFormat={fmtDuration} axisFormat={(v) => (v === null ? '' : `${v}s`)} series={[{ key: 'frt', label: 'FRT', color: 'var(--color-s1)' }, { key: 'mrt', label: 'MRT', color: 'var(--color-s3)' }]} />
        ) : (
          <EmptyState title="Select an agent in the table above" />
        )}
      </Card>
    </>
  )
}
