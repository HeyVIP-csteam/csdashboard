import { Check, Minus } from 'lucide-react'
import { PERMISSIONS, ROLE_LABELS, ROLE_PERMISSIONS, type Permission } from '../../shared/permissions'
import type { Role } from '../../shared/types'
import { Badge, Card, PageHeader } from '../components/ui/primitives'

const ROLES: Role[] = ['owner', 'admin']
const ROLE_SUMMARY: Record<Role, string> = {
  owner: 'Full control, including users and system settings.',
  admin: 'Everything except managing users and changing system settings.',
}

export function UsersPage() {
  return (
    <>
      <PageHeader title="User Management" description="Who can sign in and what each role can do. Only Owners can manage users." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Badge tone="accent">Coming in Phase 7</Badge>
        <span className="text-xs text-ink-3">Email + password sign-in. Permissions are enforced by the server, not just hidden in the UI.</span>
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        {ROLES.map((r) => (
          <Card key={r}>
            <div className="text-[13px] font-semibold text-ink">{ROLE_LABELS[r]}</div>
            <p className="mt-1 text-xs text-ink-2">{ROLE_SUMMARY[r]}</p>
          </Card>
        ))}
      </div>

      <Card title="Role permissions">
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="bg-canvas/70 text-[11px] uppercase tracking-wide text-ink-3">
                <th className="px-3 py-2 text-left font-semibold">Permission</th>
                {ROLES.map((r) => (
                  <th key={r} className="px-3 py-2 text-center font-semibold">
                    {ROLE_LABELS[r]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(Object.keys(PERMISSIONS) as Permission[]).map((p) => (
                <tr key={p} className="border-t border-line">
                  <td className="px-3 py-2.5 text-ink">{PERMISSIONS[p]}</td>
                  {ROLES.map((r) => (
                    <td key={r} className="px-3 py-2.5 text-center">
                      {ROLE_PERMISSIONS[r].has(p) ? <Check size={15} className="inline text-good" aria-label="Allowed" /> : <Minus size={15} className="inline text-ink-3" aria-label="Not allowed" />}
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
