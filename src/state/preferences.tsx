import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

/**
 * Per-viewer display preferences, remembered in this browser only:
 * theme, auto reading (auto refresh) and the timezone of the header clock.
 * Data and reports always use GMT+8 regardless of the clock timezone.
 */

export const CLOCK_ZONES = [
  { id: 'Asia/Taipei', label: 'GMT+8 · Taipei' },
  { id: 'Asia/Kolkata', label: 'GMT+5:30 · India' },
  { id: 'UTC', label: 'GMT+0 · UTC' },
] as const
export type ClockZone = (typeof CLOCK_ZONES)[number]['id']
export type Theme = 'light' | 'dark'

interface Prefs {
  theme: Theme
  setTheme: (t: Theme) => void
  autoReading: boolean
  setAutoReading: (v: boolean) => void
  clockZone: ClockZone
  setClockZone: (z: ClockZone) => void
}

const KEY = 'csdash.prefs.v1'

function read(): Partial<Pick<Prefs, 'theme' | 'autoReading' | 'clockZone'>> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}')
  } catch {
    return {}
  }
}

const PrefsContext = createContext<Prefs | null>(null)

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const saved = useMemo(read, [])
  const [theme, setTheme] = useState<Theme>(saved.theme === 'dark' ? 'dark' : 'light')
  const [autoReading, setAutoReading] = useState<boolean>(saved.autoReading ?? true)
  const [clockZone, setClockZone] = useState<ClockZone>(CLOCK_ZONES.some((z) => z.id === saved.clockZone) ? (saved.clockZone as ClockZone) : 'Asia/Taipei')

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ theme, autoReading, clockZone }))
    } catch {
      /* storage unavailable: preferences last for this visit only */
    }
  }, [theme, autoReading, clockZone])

  return <PrefsContext.Provider value={{ theme, setTheme, autoReading, setAutoReading, clockZone, setClockZone }}>{children}</PrefsContext.Provider>
}

export function usePreferences(): Prefs {
  const ctx = useContext(PrefsContext)
  if (!ctx) throw new Error('usePreferences must be used inside PreferencesProvider')
  return ctx
}
