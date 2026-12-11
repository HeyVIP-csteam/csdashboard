import { REPORTING_TZ_LABEL } from '../../shared/dates'
import type { Role } from '../../shared/types'
import { useSession } from '../state/session'
import { Badge, Card, PageHeader, Segmented } from '../components/ui/primitives'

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
  const { role, setPreviewRole } = useSession()
  return (
    <>
      <PageHeader title="Settings" description="Workspace defaults. Editable settings (branding, logo, refresh interval) are saved to the server from Phase 4." />

      <Card title="Development preview" subtitle="Until sign-in exists (Phase 7), switch the UI between roles to review what each sees">
        <Row
          label="Preview as"
          note="Changes only what the UI shows. Real permissions will be enforced by the server."
          value={<Segmented<Role> value={role} onChange={setPreviewRole} options={[{ value: 'admin', label: 'Admin' }, { value: 'viewer', label: 'Management' }]} />}
        />
      </Card>

      <Card className="mt-4" title="Workspace">
        <Row label="Region" value="INR" />
        <Row label="Reporting timezone" value={REPORTING_TZ_LABEL} note="All dates, daily boundaries and reports use GMT+8." />
        <Row label="Date format" value="11 Dec 2026" />
        <Row label="Default date range" value="Last 30 days" note="Anchored on the latest day that has data." />
        <Row label="Company name & logo" value={<Badge>Phase 4</Badge>} note="Used on management reports." />
        <Row label="Sync interval" value={<Badge>Phase 4</Badge>} />
      </Card>
    </>
  )
}
