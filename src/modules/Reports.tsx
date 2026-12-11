import { FileText } from 'lucide-react'
import { Badge, Card } from '../components/ui/primitives'

const REPORTS = [
  { name: 'Daily Performance', desc: 'One day vs previous day and same weekday last week, brand breakdown.' },
  { name: 'Weekly Performance', desc: 'Week totals, automation, agent weekly metrics, QA findings.' },
  { name: 'Monthly Performance', desc: 'Month totals and trends, containment, agents, QA, peaks.' },
  { name: 'Overall Overview', desc: 'Year-to-date executive summary across all modules.' },
  { name: 'Agent Performance', desc: 'Per-agent FRT, MRT, AHT, CSAT and volume vs team average.' },
  { name: 'Chat Peaks & Valleys', desc: 'Busiest and quietest days, weekday profile, weekly trend.' },
  { name: 'Automation Performance', desc: 'Bot vs agent volume, automation rate by brand and month.' },
]

export function ReportsPage() {
  return (
    <>

      <div className="mb-4">
        <Badge tone="accent">Available in Phase 6</Badge>
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {REPORTS.map((r) => (
          <Card key={r.name}>
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-accent-soft p-2 text-accent">
                <FileText size={16} />
              </div>
              <div>
                <div className="text-[13px] font-semibold text-ink">{r.name}</div>
                <p className="mt-1 text-xs leading-relaxed text-ink-2">{r.desc}</p>
              </div>
            </div>
          </Card>
        ))}
      </div>

    </>
  )
}
