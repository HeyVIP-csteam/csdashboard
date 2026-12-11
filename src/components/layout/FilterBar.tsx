import clsx from 'clsx'
import { CalendarRange, ChevronDown } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { BRANDS, type Brand } from '../../../shared/types'
import { PRESET_LABELS, useFilters, type Preset } from '../../state/filters'
import { useData } from '../../state/data'
import { fmtDate } from '../../lib/format'
import { Button, inputClass } from '../ui/primitives'

function usePopover() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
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
  return { open, setOpen, ref }
}

function DateFilter() {
  const { preset, range, setPreset, setCustom } = useFilters()
  const { earliestDate, latestDate } = useData()
  const { open, setOpen, ref } = usePopover()
  const [draft, setDraft] = useState(range)
  useEffect(() => setDraft(range), [range, open])

  return (
    <div className="relative" ref={ref}>
      <Button onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="dialog">
        <CalendarRange size={14} className="text-ink-3" />
        <span className="hidden sm:inline">{PRESET_LABELS[preset]} ·</span>
        <span className="tabular">
          {fmtDate(range.from, { day: 'numeric', month: 'short' })} – {fmtDate(range.to)}
        </span>
        <ChevronDown size={14} className="text-ink-3" />
      </Button>
      {open && (
        <div role="dialog" aria-label="Date range" className="absolute right-0 top-10 z-30 w-72 rounded-xl border border-line bg-surface p-3 shadow-pop">
          <div className="grid grid-cols-2 gap-1">
            {(Object.keys(PRESET_LABELS) as Preset[])
              .filter((p) => p !== 'custom')
              .map((p) => (
                <button
                  key={p}
                  onClick={() => {
                    setPreset(p as Exclude<Preset, 'custom'>)
                    setOpen(false)
                  }}
                  className={clsx('rounded-md px-2.5 py-1.5 text-left text-xs', preset === p ? 'bg-ink text-white' : 'text-ink-2 hover:bg-canvas')}
                >
                  {PRESET_LABELS[p]}
                </button>
              ))}
          </div>
          <div className="mt-3 border-t border-line pt-3">
            <div className="mb-2 text-[11px] font-medium text-ink-2">Custom range</div>
            <div className="grid grid-cols-2 gap-2">
              <input type="date" className={inputClass} min={earliestDate} max={latestDate} value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} aria-label="From" />
              <input type="date" className={inputClass} min={earliestDate} max={latestDate} value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} aria-label="To" />
            </div>
            <Button
              variant="primary"
              className="mt-2 w-full"
              disabled={!draft.from || !draft.to}
              onClick={() => {
                setCustom(draft)
                setOpen(false)
              }}
            >
              Apply
            </Button>
            <p className="mt-2 text-[10px] text-ink-3">Data available {fmtDate(earliestDate)} – {fmtDate(latestDate)}. Compared with the previous period of equal length.</p>
          </div>
        </div>
      )}
    </div>
  )
}

function BrandFilter() {
  const { brands, setBrands } = useFilters()
  const { open, setOpen, ref } = usePopover()
  const toggle = (b: Brand) => setBrands(brands.includes(b) ? brands.filter((x) => x !== b) : [...brands, b])
  const label = brands.length === 0 || brands.length === BRANDS.length ? 'All brands' : brands.join(', ')
  return (
    <div className="relative" ref={ref}>
      <Button onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="max-w-32 truncate">{label}</span>
        <ChevronDown size={14} className="text-ink-3" />
      </Button>
      {open && (
        <div className="absolute right-0 top-10 z-30 w-48 rounded-xl border border-line bg-surface p-2 shadow-pop">
          {BRANDS.map((b) => (
            <label key={b} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs text-ink hover:bg-canvas">
              <input type="checkbox" checked={brands.includes(b)} onChange={() => toggle(b)} className="accent-accent" />
              {b}
            </label>
          ))}
          <button className="mt-1 w-full rounded-md px-2 py-1.5 text-left text-xs text-accent hover:bg-canvas" onClick={() => setBrands([])}>
            Show all brands
          </button>
        </div>
      )}
    </div>
  )
}

export function FilterBar({ brand = true }: { brand?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {brand && <BrandFilter />}
      <DateFilter />
    </div>
  )
}
