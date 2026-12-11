import { REPORTING_TZ_LABEL } from '../../shared/dates'
import { Badge, Card } from '../components/ui/primitives'

function Row({ label, value, note }: { label: string; value: React.ReactNode; note?: string }) {
  return (
    <div className="flex flex-col gap-1 border-b border-line py-3 last:border-0 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <div className="text-[13px] font-medium text-ink">{label}</div>
        {note && <div className="text-[11px] text-ink-3">{note}</div>}
      </div>
      <div className="text-[13px] text-ink-2">{value}</div>
    </div>
  )
}

export function SettingsPage() {
  return (
    <>

      <Card title="Workspace">
        <Row label="Region" value="INR" />
        <Row label="Reporting timezone" value={REPORTING_TZ_LABEL}  />
        <Row label="Date format" value="11 Dec 2026" />
        <Row label="Default date range" value="Last 30 days" />
        <Row label="Company name & logo" value={<Badge>Phase 4</Badge>}  />
        <Row label="Sync interval" value={<Badge>Phase 4</Badge>} />
      </Card>
    </>
  )
}
