import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { addDays, monthEnd, monthOf, monthStart, previousPeriod, type DateRange } from '../../shared/dates'
import type { Brand } from '../../shared/types'
import { useData } from './data'

export type Preset = 'last7' | 'last30' | 'thisMonth' | 'lastMonth' | 'ytd' | 'custom'

export const PRESET_LABELS: Record<Preset, string> = {
  last7: 'Last 7 days',
  last30: 'Last 30 days',
  thisMonth: 'This month',
  lastMonth: 'Last month',
  ytd: 'Year to date',
  custom: 'Custom',
}

/** Presets are anchored on the latest date that has data, not on today, so empty future days never drag averages down. */
export function presetRange(preset: Exclude<Preset, 'custom'>, anchor: string): DateRange {
  switch (preset) {
    case 'last7':
      return { from: addDays(anchor, -6), to: anchor }
    case 'last30':
      return { from: addDays(anchor, -29), to: anchor }
    case 'thisMonth':
      return { from: monthStart(monthOf(anchor)), to: anchor }
    case 'lastMonth': {
      const prev = monthOf(addDays(monthStart(monthOf(anchor)), -1))
      return { from: monthStart(prev), to: monthEnd(prev) }
    }
    case 'ytd':
      return { from: `${anchor.slice(0, 4)}-01-01`, to: anchor }
  }
}

interface FilterState {
  preset: Preset
  range: DateRange
  previous: DateRange
  brands: Brand[] // empty = all brands
  setPreset: (p: Exclude<Preset, 'custom'>) => void
  setCustom: (r: DateRange) => void
  setBrands: (b: Brand[]) => void
}

const FilterContext = createContext<FilterState | null>(null)

export function FilterProvider({ children }: { children: ReactNode }) {
  const { latestDate } = useData()
  const [preset, setPresetState] = useState<Preset>('last30')
  const [custom, setCustomState] = useState<DateRange>(() => presetRange('last30', latestDate))
  const [brands, setBrands] = useState<Brand[]>([])

  const value = useMemo<FilterState>(() => {
    const range = preset === 'custom' ? custom : presetRange(preset, latestDate)
    return {
      preset,
      range,
      previous: previousPeriod(range),
      brands,
      setPreset: (p) => setPresetState(p),
      setCustom: (r) => {
        setCustomState(r.from <= r.to ? r : { from: r.to, to: r.from })
        setPresetState('custom')
      },
      setBrands,
    }
  }, [preset, custom, brands, latestDate])

  return <FilterContext.Provider value={value}>{children}</FilterContext.Provider>
}

export function useFilters(): FilterState {
  const ctx = useContext(FilterContext)
  if (!ctx) throw new Error('useFilters must be used inside FilterProvider')
  return ctx
}
