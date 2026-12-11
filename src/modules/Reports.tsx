import { FileText, Printer, WifiOff, Camera } from 'lucide-react'
import { Badge, Card, PageHeader } from '../components/ui/primitives'

const REPORTS = [
  { name: 'Daily Performance', desc: 'One day vs previous day and same weekday last week, brand breakdown.' },
  { name: 'Weekly Performance', desc: 'Week totals, automation, agent weekly metrics, QA findings.' },
  { name: 'Monthly Performance', desc: 'Month totals and trends, agents, QA, categories, peaks.' },
  { name: 'Overall Overview', desc: 'Year-to-date executive summary across all modules.' },
  { name: 'Agent Performance', desc: 'Per-agent FRT, MRT, AHT, CSAT and volume vs team average.' },
  { name: 'Chat Peaks & Valleys', desc: 'Busiest and quietest days, weekday profile, heatmap.' },
  { name: 'Automation Performance', desc: 'Bot vs agent volume, automation rate by brand and month.' },
]

export function ReportsPage() {
  return (
    <>
      <PageHeader title="Management Reports" description="Standalone HTML reports for management: generated from a frozen snapshot, viewable offline, printable to PDF." />

      <div className="mb-4 flex items-center gap-2">
        <Badge tone="accent">Coming in Phase 6</Badge>
        <span className="text-xs text-ink-3">Report generation is built after the real data connection (Phase 3–5), so reports never contain demo numbers.</span>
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

      <Card className="mt-4" title="What every report will include">
        <div className="grid gap-4 text-xs text-ink-2 md:grid-cols-3">
          <div className="flex gap-2.5">
            <Camera size={16} className="shrink-0 text-ink-3" />
            <p>
              <strong className="text-ink">Snapshot at generation time.</strong> The data is frozen into the file, so later changes to the Google Sheets never alter a report already sent.
            </p>
          </div>
          <div className="flex gap-2.5">
            <WifiOff size={16} className="shrink-0 text-ink-3" />
            <p>
              <strong className="text-ink">Works offline.</strong> Charts are embedded as SVG and styles are inline — no external scripts, fonts or stylesheets are loaded when it opens.
            </p>
          </div>
          <div className="flex gap-2.5">
            <Printer size={16} className="shrink-0 text-ink-3" />
            <p>
              <strong className="text-ink">Print / Save as PDF.</strong> A print layout with page breaks; company name, logo, period, timezone (GMT+8) and optional executive notes.
            </p>
          </div>
        </div>
      </Card>
    </>
  )
}
