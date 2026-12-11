import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { previousPeriod, type DateRange } from '../../shared/dates'
import type { Brand, Team } from '../../shared/types'
import { buildRangePresets, useToday, type PresetOption } from '../components/ui/DateRangePicker'

/**
 * Global date range and brand filter shared by the analytics pages.
 * Presets are anchored on today in GMT+8; days without data show N/A rather
 * than zero, and averages count only days that have data.
 */
interface FilterState {
  presetId: string | null
  presets: PresetOption[]
  range: DateRange
  previous: DateRange
  today: string
  brands: Brand[] // empty = all brands
  /** Agent team for SLA and QA figures; 'all' = both teams. */
  team: Team | 'all'
  setTeam: (t: Team | 'all') => void
  setRange: (r: DateRange, presetId: string | null) => void
  setBrands: (b: Brand[]) => void
}

const FilterContext = createContext<FilterState | null>(null)

export function FilterProvider({ children, defaultRange = 'last30' }: { children: ReactNode; defaultRange?: string }) {
  const today = useToday()
  const presets = useMemo(() => buildRangePresets(today), [today])
  const [presetId, setPresetId] = useState<string | null>(defaultRange)
  const [custom, setCustom] = useState<DateRange>(() => (presets.find((p) => p.id === defaultRange) ?? presets.find((p) => p.id === 'last30')!).range)
  const [brands, setBrands] = useState<Brand[]>([])
  const [team, setTeam] = useState<Team | 'all'>('all')

  const value = useMemo<FilterState>(() => {
    const fromPreset = presets.find((p) => p.id === presetId)
    const range = fromPreset ? fromPreset.range : custom
    return {
      presetId,
      presets,
      range,
      previous: previousPeriod(range),
      today,
      brands,
      team,
      setTeam,
      setRange: (r, id) => {
        const ordered = r.from <= r.to ? r : { from: r.to, to: r.from }
        const match = presets.find((p) => p.id === id && p.range.from === ordered.from && p.range.to === ordered.to)
        setPresetId(match ? match.id : 'custom')
        setCustom(ordered)
      },
      setBrands,
    }
  }, [presetId, presets, custom, brands, team, today])

  return <FilterContext.Provider value={value}>{children}</FilterContext.Provider>
}

export function useFilters(): FilterState {
  const ctx = useContext(FilterContext)
  if (!ctx) throw new Error('useFilters must be used inside FilterProvider')
  return ctx
}
