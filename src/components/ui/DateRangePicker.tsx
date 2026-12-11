import clsx from 'clsx'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Check, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { addDays, daysBetween, type DateRange } from '../../../shared/dates'
import { fmtDate } from '../../lib/format'

/**
 * Professional date range picker: preset list, two-month calendar with range
 * preview on hover, From/To summary, day count, Clear and Apply.
 * `mode="single"` picks one day (used by the Daily Report).
 * All dates are YYYY-MM-DD strings in the reporting timezone (GMT+8).
 */

export interface PresetOption {
  id: string
  label: string
  range: DateRange
}

const WEEK = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']

const monthKey = (d: string) => d.slice(0, 7)
function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1 + n, 1))
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`
}
function monthGrid(month: string): (string | null)[] {
  const [y, m] = month.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay() // 0 = Sunday
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const cells: (string | null)[] = Array(first).fill(null)
  for (let d = 1; d <= days; d++) cells.push(`${month}-${String(d).padStart(2, '0')}`)
  return cells
}
const monthTitle = (month: string) => fmtDate(`${month}-01`, { month: 'long', year: 'numeric' })

function Month({ month, from, to, hover, min, max, today, onPick, onHover }: {
  month: string
  from: string | null
  to: string | null
  hover: string | null
  min: string
  max: string
  today: string
  onPick: (d: string) => void
  onHover: (d: string | null) => void
}) {
  // While choosing the end date, preview the range up to the hovered day.
  const end = to ?? (from && hover ? hover : null)
  const lo = from && end ? (from < end ? from : end) : from
  const hi = from && end ? (from < end ? end : from) : from
  return (
    <div className="min-w-0">
      <div className="mb-3 text-center text-[13px] font-semibold text-ink">{monthTitle(month)}</div>
      <div className="grid grid-cols-7 text-center text-[11px] font-medium text-ink-3">
        {WEEK.map((w) => (
          <div key={w} className="pb-2">
            {w}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-1" onMouseLeave={() => onHover(null)}>
        {monthGrid(month).map((d, i) => {
          if (!d) return <div key={i} />
          const disabled = d < min || d > max
          const isEdge = d === lo || d === hi
          const inRange = lo && hi && d > lo && d < hi
          return (
            <div key={d} className={clsx('relative flex h-9 items-center justify-center', inRange && 'bg-accent-soft', d === lo && hi && hi !== lo && 'rounded-l-lg bg-accent-soft', d === hi && lo && hi !== lo && 'rounded-r-lg bg-accent-soft')}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onPick(d)}
                onMouseEnter={() => onHover(d)}
                onFocus={() => onHover(d)}
                aria-label={fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                aria-pressed={!!isEdge}
                className={clsx(
                  'relative z-10 flex h-9 w-9 items-center justify-center rounded-lg text-[13px] tabular transition-colors',
                  'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent',
                  disabled && 'cursor-not-allowed text-ink-3/40',
                  !disabled && !isEdge && 'text-ink hover:bg-canvas',
                  isEdge && 'bg-accent font-semibold text-white shadow-sm',
                  !isEdge && d === today && !disabled && 'font-semibold text-accent',
                )}
              >
                {Number(d.slice(8))}
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function DateBox({ label, value, active }: { label: string; value: string | null; active: boolean }) {
  return (
    <div className="min-w-0 flex-1">
      <div className="mb-1 text-[11px] font-medium text-ink-2">{label}</div>
      <div className={clsx('flex h-9 items-center gap-2 rounded-lg border bg-surface px-3 text-[13px]', active ? 'border-accent ring-2 ring-accent/15' : 'border-line')}>
        <CalendarDays size={14} className="shrink-0 text-ink-3" />
        <span className={clsx('truncate tabular', value ? 'font-medium text-ink' : 'text-ink-3')}>{value ? fmtDate(value) : 'Select a date'}</span>
      </div>
    </div>
  )
}

export function rangeLabel(r: DateRange): string {
  if (r.from === r.to) return fmtDate(r.from)
  const sameYear = r.from.slice(0, 4) === r.to.slice(0, 4)
  return `${fmtDate(r.from, sameYear ? { day: 'numeric', month: 'short' } : undefined)} – ${fmtDate(r.to)}`
}

export function DateRangePicker({ value, presetId, presets, min, max, today, mode = 'range', onApply, align = 'right' }: {
  value: DateRange
  presetId: string | null
  presets: PresetOption[]
  min: string
  max: string
  today: string
  mode?: 'range' | 'single'
  onApply: (range: DateRange, presetId: string | null) => void
  align?: 'left' | 'right'
}) {
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState<string | null>(value.from)
  const [to, setTo] = useState<string | null>(value.to)
  const [preset, setPreset] = useState<string | null>(presetId)
  const [hover, setHover] = useState<string | null>(null)
  const [leftMonth, setLeftMonth] = useState(monthKey(value.from))
  const ref = useRef<HTMLDivElement>(null)
  const single = mode === 'single'
  const maxMonth = monthKey(max)
  const minMonth = monthKey(min)

  // Show the selected month on the left, unless it is the last month available — then it goes on the right.
  const placeMonths = (d: string) => setLeftMonth(single || monthKey(d) < maxMonth ? monthKey(d) : shiftMonth(maxMonth, -1) < minMonth ? minMonth : shiftMonth(maxMonth, -1))

  const reset = () => {
    setFrom(value.from)
    setTo(value.to)
    setPreset(presetId)
    setHover(null)
    placeMonths(value.from)
  }

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const pick = (d: string) => {
    setPreset('custom')
    if (single) {
      setFrom(d)
      setTo(d)
      return
    }
    if (!from || to) {
      setFrom(d)
      setTo(null)
    } else if (d < from) {
      setTo(from)
      setFrom(d)
    } else setTo(d)
  }

  const choosePreset = (p: PresetOption) => {
    setPreset(p.id)
    setFrom(p.range.from)
    setTo(p.range.to)
    placeMonths(p.range.from)
  }

  const end = to ?? (single ? from : null)
  const days = from && end ? daysBetween(from, end) + 1 : 0
  const canApply = !!from && (single || !!to)
  const months = single ? [leftMonth] : [leftMonth, shiftMonth(leftMonth, 1)]
  const lastShown = months[months.length - 1]

  const triggerPreset = presets.find((p) => p.id === presetId)
  const triggerText = triggerPreset && presetId !== 'custom' ? `${triggerPreset.label} (${rangeLabel(value)})` : rangeLabel(value)

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => {
          if (!open) reset()
          setOpen(!open)
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={clsx(
          'inline-flex h-9 items-center gap-2 rounded-lg border bg-surface px-3 text-[13px] font-medium text-ink transition-colors hover:bg-canvas',
          open ? 'border-accent ring-2 ring-accent/15' : 'border-line',
        )}
      >
        <CalendarDays size={15} className="text-ink-3" />
        <span className="max-w-[16rem] truncate tabular sm:max-w-none">{triggerText}</span>
        <ChevronDown size={14} className={clsx('text-ink-3 transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40 bg-navy-950/30 sm:hidden" aria-hidden />
          <div
            role="dialog"
            aria-label={single ? 'Select date' : 'Select date range'}
            className={clsx(
              'z-50 flex flex-col overflow-hidden border border-line bg-surface shadow-pop',
              'fixed inset-x-0 bottom-0 max-h-[92vh] rounded-t-2xl',
              'sm:absolute sm:inset-x-auto sm:bottom-auto sm:top-11 sm:max-h-none sm:rounded-xl',
              align === 'right' ? 'sm:right-0' : 'sm:left-0',
              single ? 'sm:w-[480px]' : 'sm:w-[720px]',
            )}
          >
            <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
              <div className="flex items-center gap-2 text-[15px] font-semibold text-ink">
                <CalendarDays size={18} className="text-accent" />
                {single ? 'Select date' : 'Select date range'}
              </div>
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-1 text-ink-3 hover:bg-canvas hover:text-ink" aria-label="Close">
                <X size={18} />
              </button>
            </div>

            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto sm:flex-row">
              <nav className="flex shrink-0 gap-1 overflow-x-auto border-b border-line bg-canvas/60 p-2 sm:w-44 sm:flex-col sm:overflow-visible sm:border-b-0 sm:border-r sm:p-3" aria-label="Presets">
                {presets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => choosePreset(p)}
                    className={clsx(
                      'flex shrink-0 items-center justify-between gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-left text-[13px] font-medium transition-colors',
                      preset === p.id ? 'bg-accent text-white shadow-sm' : 'text-ink-2 hover:bg-surface hover:text-ink',
                    )}
                  >
                    {p.label}
                    {preset === p.id && <Check size={14} className="hidden sm:block" />}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setPreset('custom')}
                  className={clsx(
                    'flex shrink-0 items-center justify-between gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-left text-[13px] font-medium transition-colors',
                    preset === 'custom' ? 'bg-accent text-white shadow-sm' : 'text-ink-2 hover:bg-surface hover:text-ink',
                  )}
                >
                  {single ? 'Pick a date' : 'Custom range'}
                  {preset === 'custom' && <Check size={14} className="hidden sm:block" />}
                </button>
              </nav>

              <div className="min-w-0 flex-1">
                <div className="relative px-5 pb-4 pt-4">
                  <button
                    type="button"
                    onClick={() => setLeftMonth(shiftMonth(leftMonth, -1))}
                    disabled={leftMonth <= minMonth}
                    className="absolute left-4 top-3 rounded-lg border border-line p-1.5 text-ink-2 hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-40"
                    aria-label="Previous month"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeftMonth(shiftMonth(leftMonth, 1))}
                    disabled={lastShown >= maxMonth}
                    className="absolute right-4 top-3 rounded-lg border border-line p-1.5 text-ink-2 hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-40"
                    aria-label="Next month"
                  >
                    <ChevronRight size={16} />
                  </button>
                  <div className={clsx('grid gap-8', single ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2')}>
                    {months.map((m, i) => (
                      <div key={m} className={clsx(!single && i === 1 && 'hidden sm:block')}>
                        <Month month={m} from={from} to={single ? from : to} hover={single ? null : hover} min={min} max={max} today={today} onPick={pick} onHover={setHover} />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="border-t border-line px-5 py-4">
                  {single ? (
                    <DateBox label="Date" value={from} active />
                  ) : (
                    <div className="flex gap-3">
                      <DateBox label="From" value={from} active={!from || !!to} />
                      <DateBox label="To" value={to} active={!!from && !to} />
                    </div>
                  )}
                  <p className="mt-2 text-[11px] text-ink-3">
                    {single ? 'Click a day to select it.' : !from || to ? 'Select a start date, then an end date.' : 'Now select the end date.'} Dates after {fmtDate(max)} are not available. Times are GMT+8.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-line bg-canvas/60 px-5 py-3">
              <div className="text-[13px] font-semibold text-ink tabular">{days ? `${days} ${days === 1 ? 'day' : 'days'} selected` : from ? 'Select an end date' : 'No dates selected'}</div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setFrom(null)
                    setTo(null)
                    setPreset('custom')
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3.5 text-[13px] font-medium text-ink hover:bg-canvas"
                >
                  <X size={14} /> Clear
                </button>
                <button
                  type="button"
                  disabled={!canApply}
                  onClick={() => {
                    if (!from) return
                    onApply({ from, to: single ? from : (to ?? from) }, preset)
                    setOpen(false)
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-4 text-[13px] font-semibold text-white shadow-sm hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Check size={14} /> {single ? 'Apply date' : 'Apply range'}
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

/** Standard presets, anchored on today in GMT+8 and capped at the latest selectable day. */
export function buildRangePresets(today: string): PresetOption[] {
  const monthStart = `${today.slice(0, 7)}-01`
  const prevMonthEnd = addDays(monthStart, -1)
  const prevMonthStart = `${prevMonthEnd.slice(0, 7)}-01`
  return [
    { id: 'today', label: 'Today', range: { from: today, to: today } },
    { id: 'yesterday', label: 'Yesterday', range: { from: addDays(today, -1), to: addDays(today, -1) } },
    { id: 'last7', label: 'Last 7 days', range: { from: addDays(today, -6), to: today } },
    { id: 'last30', label: 'Last 30 days', range: { from: addDays(today, -29), to: today } },
    { id: 'thisMonth', label: 'This month', range: { from: monthStart, to: today } },
    { id: 'lastMonth', label: 'Last month', range: { from: prevMonthStart, to: prevMonthEnd } },
    { id: 'ytd', label: 'Year to date', range: { from: `${today.slice(0, 4)}-01-01`, to: today } },
  ]
}

export function buildDayPresets(today: string, latestWithData: string): PresetOption[] {
  const list: PresetOption[] = [
    { id: 'today', label: 'Today', range: { from: today, to: today } },
    { id: 'yesterday', label: 'Yesterday', range: { from: addDays(today, -1), to: addDays(today, -1) } },
  ]
  if (latestWithData !== today && latestWithData !== addDays(today, -1)) list.push({ id: 'latest', label: 'Latest with data', range: { from: latestWithData, to: latestWithData } })
  return list
}

export function useToday(): string {
  return useMemo(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date()), [])
}
