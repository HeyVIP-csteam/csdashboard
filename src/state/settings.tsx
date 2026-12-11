import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { applyTargets } from '../../shared/kpi'
import { DEFAULT_SETTINGS, type AppSettings } from '../../shared/settings'
import { api } from '../lib/api'
import { useSession } from './session'

interface SettingsState {
  settings: AppSettings
  /** Saves and applies new settings everywhere. Throws ApiError with fieldErrors when invalid. */
  save: (s: AppSettings) => Promise<void>
  /** Changes whenever settings are applied; pages keyed on it recompute with the new targets. */
  version: number
}

const SettingsContext = createContext<SettingsState | null>(null)

export function SettingsProvider({ children }: { children: ReactNode }) {
  const { mode } = useSession()
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS)
  const [version, setVersion] = useState(0)

  const apply = useCallback((s: AppSettings) => {
    applyTargets(s)
    setSettings(s)
    setVersion((v) => v + 1)
  }, [])

  useEffect(() => {
    if (mode !== 'signedIn') return
    api<{ settings: AppSettings }>('/api/settings')
      .then((r) => apply(r.settings))
      .catch(() => {
        /* keep defaults */
      })
  }, [mode, apply])

  const save = useCallback(
    async (s: AppSettings) => {
      const r = await api<{ settings: AppSettings }>('/api/settings', { method: 'PUT', body: JSON.stringify(s) })
      apply(r.settings)
    },
    [apply],
  )

  return <SettingsContext.Provider value={{ settings, save, version }}>{children}</SettingsContext.Provider>
}

export function useSettings(): SettingsState {
  const ctx = useContext(SettingsContext)
  if (!ctx) throw new Error('useSettings must be used inside SettingsProvider')
  return ctx
}
