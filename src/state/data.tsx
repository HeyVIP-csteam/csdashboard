import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Dataset } from '../../shared/types'
import { buildDemoDataset } from '../data/demo'
import { usePreferences } from './preferences'

/** How often Auto reading checks the server for newly synced data. */
export const AUTO_READ_INTERVAL_MS = 5 * 60 * 1000

interface DataState {
  dataset: Dataset
  isDemo: boolean
  /** Latest date that actually has volume data. */
  latestDate: string
  earliestDate: string
  /** When the dashboard last checked the server for new data (Auto reading or manual). */
  lastChecked: string | null
  checking: boolean
  checkNow: () => Promise<void>
}

const DataContext = createContext<DataState | null>(null)

export function DataProvider({ children }: { children: ReactNode }) {
  const { autoReading } = usePreferences()
  // Phase 2–4: demo data. Phase 5 loads the dataset from the analytics API here.
  const base = useMemo(() => {
    const dataset = buildDemoDataset()
    const dates = dataset.daily.filter((d) => d.agent !== null || d.bot !== null).map((d) => d.date).sort()
    return { dataset, isDemo: dataset.freshness.status === 'demo', latestDate: dates[dates.length - 1], earliestDate: dates[0] }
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
    if (!autoReading) return
    checkNow()
    const id = setInterval(checkNow, AUTO_READ_INTERVAL_MS)
    return () => clearInterval(id)
  }, [autoReading, checkNow])

  return <DataContext.Provider value={{ ...base, lastChecked, checking, checkNow }}>{children}</DataContext.Provider>
}

export function useData(): DataState {
  const ctx = useContext(DataContext)
  if (!ctx) throw new Error('useData must be used inside DataProvider')
  return ctx
}
