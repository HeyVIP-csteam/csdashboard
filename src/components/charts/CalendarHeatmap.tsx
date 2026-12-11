import { useMemo, useState } from 'react'
import { WEEKDAYS, addDays, weekStartOf, weekdayIndex } from '../../../shared/dates'
import type { DayPoint } from '../../../shared/kpi'
import { fmtDate, fmtDateShort, fmtInt } from '../../lib/format'

/** Sequential single-hue ramp (light → dark), validated reference blue. */
const RAMP = ['#e3eefc', '#b6d5f8', '#84b9f3', '#519ced', '#257de0', '#1b64be', '#0f4a96']

/**
 * Day-of-week × week heatmap. The INR sheets record daily totals only (no
 * hours), so this replaces the hour × weekday heatmap: rows are weekdays,
 * columns are weeks, colour is total conversations that day.
 */
export function CalendarHeatmap({ points }: { points: DayPoint[] }) {
  const [hover, setHover] = useState<DayPoint | null>(null)

  const { weeks, max, min } = useMemo(() => {
    const byDate = new Map(points.map((p) => [p.date, p]))
    const first = points[0]?.date
    const last = points[points.length - 1]?.date
    const weeks: { start: string; days: (DayPoint | null | undefined)[] }[] = []
    if (first && last) {
      for (let ws = weekStartOf(first); ws <= last; ws = addDays(ws, 7)) {
        weeks.push({
          start: ws,
          days: Array.from({ length: 7 }, (_, i) => {
            const d = addDays(ws, i)
            if (d < first || d > last) return undefined // outside the selected range
            return byDate.get(d) ?? null
          }),
        })
      }
    }
    const vals = points.map((p) => p.total).filter((v): v is number => v !== null)
    return { weeks, max: vals.length ? Math.max(...vals) : 0, min: vals.length ? Math.min(...vals) : 0 }
  }, [points])

  const colorFor = (v: number) => {
    if (max === min) return RAMP[3]
    const t = (v - min) / (max - min)
    return RAMP[Math.min(RAMP.length - 1, Math.floor(t * RAMP.length))]
  }

  if (!weeks.length) return null
  const cell = weeks.length <= 6 ? 30 : weeks.length <= 14 ? 24 : weeks.length <= 30 ? 17 : 12

  return (
    <div>
      <div className="flex gap-3 overflow-x-auto pb-1">
        <div className="flex shrink-0 flex-col gap-[3px] pt-5">
          {WEEKDAYS.map((w) => (
            <div key={w} className="text-[10px] leading-none text-ink-3" style={{ height: cell, lineHeight: `${cell}px` }}>
              {w}
            </div>
          ))}
        </div>
        <div className="flex gap-[3px]" onMouseLeave={() => setHover(null)}>
          {weeks.map((wk, wi) => (
            <div key={wk.start} className="flex flex-col gap-[3px]">
              <div className="h-4 text-[10px] leading-4 text-ink-3" style={{ width: cell }}>
                {wi === 0 || wk.start.slice(8) <= '07' ? fmtDateShort(wk.start).split(' ')[1] : ''}
              </div>
              {wk.days.map((d, i) =>
                d === undefined ? (
                  <div key={i} style={{ width: cell, height: cell }} />
                ) : d === null || d.total === null ? (
                  <div key={i} title="No data recorded" className="rounded-[3px] border border-dashed border-line-strong" style={{ width: cell, height: cell }} />
                ) : (
                  <button
                    key={i}
                    aria-label={`${fmtDate(d.date)}: ${fmtInt(d.total)} conversations`}
                    onMouseEnter={() => setHover(d)}
                    onFocus={() => setHover(d)}
                    className="rounded-[3px] outline-offset-1 hover:outline-2 hover:outline-ink focus-visible:outline-2 focus-visible:outline-ink"
                    style={{ width: cell, height: cell, background: colorFor(d.total) }}
                  />
                ),
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="min-h-5 text-xs text-ink-2">
          {hover ? (
            <span>
              <span className="font-medium text-ink">{fmtDate(hover.date)}</span> · {WEEKDAYS[weekdayIndex(hover.date)]} · <span className="tabular">{fmtInt(hover.total)}</span> conversations ({fmtInt(hover.agent)} agent · {fmtInt(hover.bot)} bot)
            </span>
          ) : (
            <span className="text-ink-3">Hover a day for details</span>
          )}
        </div>
        <div className="flex items-center gap-1.5 text-[10px] text-ink-3">
          <span className="tabular">{fmtInt(min)}</span>
          {RAMP.map((c) => (
            <span key={c} className="h-2.5 w-4 rounded-sm" style={{ background: c }} />
          ))}
          <span className="tabular">{fmtInt(max)}</span>
          <span className="ml-2 inline-block h-2.5 w-2.5 rounded-sm border border-dashed border-line-strong" /> no data
        </div>
      </div>
    </div>
  )
}
