import { Check, Minus } from 'lucide-react'
import { Badge, Card, PageHeader } from '../components/ui/primitives'

const MATRIX: [string, boolean, boolean][] = [
  ['View all dashboard modules', true, true],
  ['Apply date and brand filters', true, true],
  ['Generate and download management reports', true, true],
  ['Manage Google Sheets connections and column mapping', true, false],
  ['Configure synchronisation', true, false],
  ['Manage users', true, false],
  ['Change system settings', true, false],
  ['View system and sync logs', true, false],
]

export function UsersPage() {
  return (
    <>
      <PageHeader title="User Management" description="Who can sign in and what each role can do." />
      <div className="mb-4 flex items-center gap-2">
        <Badge tone="accent">Coming in Phase 7</Badge>
        <span className="text-xs text-ink-3">Email + password sign-in with Admin and Management roles. Permissions are enforced by the server, not just hidden in the UI.</span>
      </div>
      <Card title="Role permissions">
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="bg-canvas/70 text-[11px] uppercase tracking-wide text-ink-3">
                <th className="px-3 py-2 text-left font-semibold">Permission</th>
                <th className="px-3 py-2 text-center font-semibold">Admin</th>
                <th className="px-3 py-2 text-center font-semibold">Management</th>
              </tr>
            </thead>
            <tbody>
              {MATRIX.map(([label, admin, viewer]) => (
                <tr key={label} className="border-t border-line">
                  <td className="px-3 py-2.5 text-ink">{label}</td>
                  {[admin, viewer].map((ok, i) => (
                    <td key={i} className="px-3 py-2.5 text-center">
                      {ok ? <Check size={15} className="inline text-good" aria-label="Allowed" /> : <Minus size={15} className="inline text-ink-3" aria-label="Not allowed" />}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  )
}
