import { createContext, useContext, useMemo, type ReactNode } from 'react'
import type { Dataset } from '../../shared/types'
import { buildDemoDataset } from '../data/demo'

interface DataState {
  dataset: Dataset
  isDemo: boolean
  /** Latest date that actually has volume data — the anchor for relative date presets. */
  latestDate: string
  earliestDate: string
}

const DataContext = createContext<DataState | null>(null)

export function DataProvider({ children }: { children: ReactNode }) {
  // Phase 2: demo data only. Phase 5 replaces this with the analytics API.
  const value = useMemo<DataState>(() => {
    const dataset = buildDemoDataset()
    const dates = dataset.daily.filter((d) => d.agent !== null || d.bot !== null).map((d) => d.date).sort()
    return { dataset, isDemo: dataset.freshness.status === 'demo', latestDate: dates[dates.length - 1], earliestDate: dates[0] }
  }, [])
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>
}

export function useData(): DataState {
  const ctx = useContext(DataContext)
  if (!ctx) throw new Error('useData must be used inside DataProvider')
  return ctx
}
