import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Dataset } from '../../shared/types'

/** How often the dashboard checks the server for newly synced data (always on, in the background). */
export const AUTO_READ_INTERVAL_MS = 5 * 60 * 1000

interface DataState {
  dataset: Dataset
  /** True when no data has been synced yet. */
  isEmpty: boolean
  /** Latest date that actually has volume data. */
  latestDate: string
  earliestDate: string
  /** When the dashboard last checked the server for new data. */
  lastChecked: string | null
  checking: boolean
  checkNow: () => Promise<void>
}

const DataContext = createContext<DataState | null>(null)

export function DataProvider({ children }: { children: ReactNode }) {
  // No data until Google Sheets are connected and synced. Phase 5 loads the dataset from the analytics API here.
  const base = useMemo(() => {
    const dataset: Dataset = { daily: [], agentWeekly: [], mistakes: [], freshness: { status: 'none', lastSuccessfulSync: null, lastAttempt: null, lastError: null } }
    const dates = dataset.daily.filter((d) => d.agent !== null || d.bot !== null).map((d) => d.date).sort()
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date())
    return { dataset, isEmpty: dates.length === 0, latestDate: dates[dates.length - 1] ?? today, earliestDate: dates[0] ?? `${today.slice(0, 4)}-01-01` }
  }, [])
  const [lastChecked, setLastChecked] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)

  const checkNow = useCallback(async () => {
    setChecking(true)
    try {
      // Asks the server for the current data freshness. Until Phase 5 there is nothing new to load.
      await fetch('/api/meta', { cache: 'no-store' }).catch(() => null)
    } finally {
      setLastChecked(new Date().toISOString())
      setChecking(false)
    }
  }, [])

  useEffect(() => {
    checkNow()
    const id = setInterval(checkNow, AUTO_READ_INTERVAL_MS)
    return () => clearInterval(id)
  }, [checkNow])

  return <DataContext.Provider value={{ ...base, lastChecked, checking, checkNow }}>{children}</DataContext.Provider>
}

export function useData(): DataState {
  const ctx = useContext(DataContext)
  if (!ctx) throw new Error('useData must be used inside DataProvider')
  return ctx
}
