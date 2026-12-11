import { createContext, useContext, useState, type ReactNode } from 'react'
import type { Role } from '../../shared/types'
import { ROLE_LABELS, can, type Permission } from '../../shared/permissions'

/**
 * Phase 2 placeholder: there is no login yet, so the UI lets a developer
 * preview each role. This only changes what the UI shows — real permissions
 * are enforced by the Worker API in Phase 7, never by hiding buttons alone.
 */
interface SessionState {
  role: Role
  name: string
  can: (p: Permission) => boolean
  setPreviewRole: (r: Role) => void
}

const SessionContext = createContext<SessionState | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [role, setRole] = useState<Role>('owner')
  return <SessionContext.Provider value={{ role, name: `${ROLE_LABELS[role]} (preview)`, can: (p) => can(role, p), setPreviewRole: setRole }}>{children}</SessionContext.Provider>
}

export function useSession(): SessionState {
  const ctx = useContext(SessionContext)
  if (!ctx) throw new Error('useSession must be used inside SessionProvider')
  return ctx
}
