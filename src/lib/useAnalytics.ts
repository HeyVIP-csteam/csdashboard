import { useMemo } from 'react'
import { eachDay, type DateRange } from '../../shared/dates'
import { byDate, filterDaily, mistakesInRange, teamSummary, volumeTotals, weeksForRange } from '../../shared/kpi'
import { useData } from '../state/data'
import { useFilters } from '../state/filters'

/** Everything a page needs for one date range, computed through shared/kpi.ts only. */
export function useRangeAnalytics(range: DateRange, allBrands = false) {
  const { dataset } = useData()
  const filters = useFilters()
  const brands = allBrands ? [] : filters.brands
  return useMemo(() => {
    const daily = filterDaily(dataset.daily, range, brands)
    const weeks = weeksForRange(dataset.agentWeekly, range)
    return {
      range,
      daily,
      points: byDate(daily, eachDay(range)),
      volume: volumeTotals(daily),
      weeks,
      team: teamSummary(weeks),
      mistakes: mistakesInRange(dataset.mistakes, range),
    }
  }, [dataset, range, brands])
}

/** Current filter range and the previous period of equal length. */
export function useFilteredAnalytics() {
  const { range, previous } = useFilters()
  const current = useRangeAnalytics(range)
  const prior = useRangeAnalytics(previous)
  return { current, prior }
}
