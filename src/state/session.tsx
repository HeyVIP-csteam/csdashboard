import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { AuthState, PublicUser } from '../../shared/auth'
import { can, type Permission } from '../../shared/permissions'
import type { Role } from '../../shared/types'
import { api, post } from '../lib/api'
import { detectMode } from '../lib/sourcesApi'

/**
 * Who is using the dashboard.
 *  - signedIn:  a real session from the API; role comes from the server
 *  - setup:     no user exists yet — the first Owner must be created
 *  - signedOut: show the sign-in page
 *  - preview:   static design preview with no server; a role can be previewed (UI only)
 * The UI hides what a role cannot do, but the API enforces every permission.
 */
export type SessionMode = 'loading' | 'preview' | 'setup' | 'signedOut' | 'signedIn'

interface SessionState {
  mode: SessionMode
  user: PublicUser | null
  role: Role
  name: string
  can: (p: Permission) => boolean
  refresh: () => Promise<void>
  signOut: () => Promise<void>
  setPreviewRole: (r: Role) => void
}

const SessionContext = createContext<SessionState | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<SessionMode>('loading')
  const [user, setUser] = useState<PublicUser | null>(null)
  const [previewRole, setPreviewRole] = useState<Role>('owner')

  const refresh = useCallback(async () => {
    if ((await detectMode()) === 'browser') {
      setMode('preview')
      setUser(null)
      return
    }
    try {
      const s = await api<AuthState>('/api/auth/state')
      setUser(s.user)
      setMode(s.user ? 'signedIn' : s.setupRequired ? 'setup' : 'signedOut')
    } catch {
      setMode('signedOut')
    }
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  const signOut = useCallback(async () => {
    try {
      await post('/api/auth/logout')
    } finally {
      setUser(null)
      setMode('signedOut')
    }
  }, [])

  const role: Role = mode === 'signedIn' && user ? user.role : previewRole
  const value: SessionState = {
    mode,
    user,
    role,
    name: user?.name ?? 'Preview user',
    can: (p) => can(role, p),
    refresh,
    signOut,
    setPreviewRole,
  }
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionState {
  const ctx = useContext(SessionContext)
  if (!ctx) throw new Error('useSession must be used inside SessionProvider')
  return ctx
}
