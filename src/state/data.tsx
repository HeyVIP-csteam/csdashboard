import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Dataset, Freshness } from '../../shared/types'
import { api, post } from '../lib/api'
import { useFilters } from './filters'
import { useSession } from './session'

/** How often the dashboard asks the server whether newer data has been synced. */
export const AUTO_READ_INTERVAL_MS = 5 * 60 * 1000

const NO_FRESHNESS: Freshness = { status: 'none', lastSuccessfulSync: null, lastAttempt: null, lastError: null }
const EMPTY: Dataset = { daily: [], agentWeekly: [], mistakes: [], freshness: NO_FRESHNESS, warnings: [] }

interface Status {
  version: string
  freshness: Freshness
  sources: string[]
}

interface DataState {
  dataset: Dataset
  /** Every synced row, before the team filter (reports pick their own team). */
  allData: Dataset
  /** True while the first load is in flight. */
  loading: boolean
  /** True when no data has been synced yet. */
  isEmpty: boolean
  /** Latest date that actually has volume data. */
  latestDate: string
  earliestDate: string
  /** Refresh: re-read every enabled Google Sheet now, then reload. */
  refresh: () => Promise<void>
  syncing: boolean
  /** Sources done / total during a refresh. */
  progress: { done: number; total: number } | null
  /** Errors from the last refresh, one per failed sheet. */
  syncErrors: string[]
  /** Both Internal and Outsource agent data exist (checked before any team filter). */
  hasTeams: boolean
}

const DataContext = createContext<DataState | null>(null)

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date())

export function DataProvider({ children }: { children: ReactNode }) {
  const { mode } = useSession()
  const live = mode === 'signedIn'
  const [dataset, setDataset] = useState<Dataset>(EMPTY)
  const [loading, setLoading] = useState(live)
  const [syncing, setSyncing] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [syncErrors, setSyncErrors] = useState<string[]>([])
  const version = useRef<string | null>(null)

  const load = useCallback(async () => {
    const d = await api<Dataset>('/api/data')
    setDataset({ ...EMPTY, ...d })
  }, [])

  const poll = useCallback(async () => {
    try {
      const s = await api<Status>('/api/data/status')
      if (s.version !== version.current) {
        version.current = s.version
        await load()
      } else setDataset((d) => ({ ...d, freshness: s.freshness }))
    } catch {
      /* offline or signed out: keep what is on screen */
    }
  }, [load])

  useEffect(() => {
    if (!live) {
      setLoading(false)
      return
    }
    let alive = true
    ;(async () => {
      await poll()
      if (alive) setLoading(false)
    })()
    // Sheets that are out of date refresh in the background when data is requested; look again shortly after.
    const soon = setTimeout(poll, 25_000)
    const id = setInterval(poll, AUTO_READ_INTERVAL_MS)
    return () => {
      alive = false
      clearTimeout(soon)
      clearInterval(id)
    }
  }, [live, poll])

  const refresh = useCallback(async () => {
    if (!live || syncing) return
    setSyncing(true)
    setSyncErrors([])
    try {
      const s = await api<Status>('/api/data/status')
      setProgress({ done: 0, total: s.sources.length })
      const errors: string[] = []
      for (const [i, id] of s.sources.entries()) {
        try {
          await post(`/api/sync/${id}`)
        } catch (e) {
          errors.push(e instanceof Error ? e.message : 'Sync failed')
        }
        setProgress({ done: i + 1, total: s.sources.length })
      }
      setSyncErrors(errors)
      version.current = null
      await poll()
    } catch (e) {
      setSyncErrors([e instanceof Error ? e.message : 'Refresh failed'])
    } finally {
      setSyncing(false)
      setProgress(null)
    }
  }, [live, syncing, poll])

  const derived = useMemo(() => {
    const dates = dataset.daily
      .filter((d) => d.agent !== null || d.bot !== null)
      .map((d) => d.date)
      .sort()
    const t = today()
    const isEmpty = dataset.daily.length === 0 && dataset.agentWeekly.length === 0 && dataset.mistakes.length === 0
    const hasTeams = dataset.agentWeekly.some((r) => r.team === 'Outsource') || dataset.mistakes.some((r) => r.team === 'Outsource')
    return { isEmpty, hasTeams, latestDate: dates[dates.length - 1] ?? t, earliestDate: dates[0] ?? `${t.slice(0, 4)}-01-01` }
  }, [dataset])

  return <DataContext.Provider value={{ dataset, allData: dataset, loading, ...derived, refresh, syncing, progress, syncErrors }}>{children}</DataContext.Provider>
}

export function useData(): DataState {
  const ctx = useContext(DataContext)
  if (!ctx) throw new Error('useData must be used inside DataProvider')
  return ctx
}

/** Narrows agent and QA data to the team chosen in the filter bar. Chat volume covers both teams and is left as is. */
export function TeamScope({ children }: { children: ReactNode }) {
  const parent = useData()
  const { team } = useFilters()
  const value = useMemo(() => {
    if (team === 'all') return parent
    const ds = parent.dataset
    return {
      ...parent,
      dataset: {
        ...ds,
        agentWeekly: ds.agentWeekly.filter((r) => r.team === team),
        agentDaily: ds.agentDaily?.filter((r) => r.team === team),
        mistakes: ds.mistakes.filter((r) => (r.team ?? 'Internal') === team),
      },
    }
  }, [parent, team])
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>
}

/** True when Outsource data exists, so a team choice is meaningful. Uses the unfiltered data, so the switch never hides itself. */
export function useHasTeams(): boolean {
  return useData().hasTeams
}
