import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { AuthState, PublicUser } from '../../shared/auth'
import { can, type Permission } from '../../shared/permissions'
import type { Role } from '../../shared/types'
import { idleSeconds, markActive } from '../lib/activity'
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
  /** Why the person was signed out, shown on the sign-in page */
  signedOutReason: string | null
  /** Seconds left before the idle sign-out, while the warning is showing */
  idleWarning: number | null
  stayActive: () => void
}

const SessionContext = createContext<SessionState | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<SessionMode>('loading')
  const [user, setUser] = useState<PublicUser | null>(null)
  const [previewRole, setPreviewRole] = useState<Role>('owner')
  const [idleMinutes, setIdleMinutes] = useState(60)
  const [reason, setReason] = useState<string | null>(null)
  const [idleWarning, setIdleWarning] = useState<number | null>(null)

  const refresh = useCallback(async () => {
    if ((await detectMode()) === 'browser') {
      setMode('preview')
      setUser(null)
      return
    }
    try {
      const s = await api<AuthState>('/api/auth/state')
      setUser(s.user)
      if (s.idleMinutes) setIdleMinutes(s.idleMinutes)
      if (s.user) setReason(null)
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
      setIdleWarning(null)
      setMode('signedOut')
    }
  }, [])

  // The server ended the session (idle time passed, account removed or disabled).
  useEffect(() => {
    const onSignedOut = () => {
      setMode((m) => {
        if (m === 'signedIn') {
          setReason('You were signed out. Sign in again to continue.')
          setUser(null)
          setIdleWarning(null)
          return 'signedOut'
        }
        return m
      })
    }
    window.addEventListener('hv:signed-out', onSignedOut)
    return () => window.removeEventListener('hv:signed-out', onSignedOut)
  }, [])

  // Idle sign-out: a warning 60 s before, then sign out. Activity in any tab resets it.
  useEffect(() => {
    if (mode !== 'signedIn') return
    const limit = idleMinutes * 60
    const tick = () => {
      const idle = idleSeconds()
      if (idle >= limit) {
        setReason(`You were signed out after ${idleMinutes >= 60 ? `${idleMinutes / 60} hour${idleMinutes > 60 ? 's' : ''}` : `${idleMinutes} minutes`} without activity.`)
        void signOut()
      } else setIdleWarning(limit - idle <= 60 ? limit - idle : null)
    }
    tick()
    const t = setInterval(tick, 1000)
    return () => clearInterval(t)
  }, [mode, idleMinutes, signOut])

  const stayActive = useCallback(() => {
    markActive()
    setIdleWarning(null)
    void api('/api/auth/state').catch(() => undefined) // tells the server about the activity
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
    signedOutReason: reason,
    idleWarning: mode === 'signedIn' ? idleWarning : null,
    stayActive,
  }
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionState {
  const ctx = useContext(SessionContext)
  if (!ctx) throw new Error('useSession must be used inside SessionProvider')
  return ctx
}
