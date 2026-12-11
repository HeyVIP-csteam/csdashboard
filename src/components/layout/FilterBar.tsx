import clsx from 'clsx'
import { Check, ChevronDown, Tag } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { BRANDS, type Brand } from '../../../shared/types'
import { useFilters } from '../../state/filters'
import { useData, useHasTeams } from '../../state/data'
import { Segmented } from '../ui/primitives'
import { DateRangePicker } from '../ui/DateRangePicker'
import { BRAND_COLORS } from '../charts/charts'

function BrandFilter() {
  const { brands, setBrands } = useFilters()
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
  const toggle = (b: Brand) => setBrands(brands.includes(b) ? brands.filter((x) => x !== b) : [...brands, b])
  const all = brands.length === 0 || brands.length === BRANDS.length
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className={clsx('inline-flex h-9 items-center gap-2 rounded-lg border bg-surface px-3 text-[13px] font-medium text-ink hover:bg-canvas', open ? 'border-accent ring-2 ring-accent/15' : 'border-line')}
      >
        <Tag size={14} className="text-ink-3" />
        <span className="max-w-36 truncate">{all ? 'All brands' : brands.join(', ')}</span>
        <ChevronDown size={14} className={clsx('text-ink-3 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="absolute right-0 top-11 z-30 w-56 overflow-hidden rounded-xl border border-line bg-surface shadow-pop">
          <div className="border-b border-line px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-ink-3">Brands</div>
          <div className="p-1.5">
            <button type="button" onClick={() => setBrands([])} className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-[13px] text-ink hover:bg-canvas">
              All brands {all && <Check size={14} className="text-accent" />}
            </button>
            {BRANDS.map((b) => (
              <label key={b} className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] text-ink hover:bg-canvas">
                <input type="checkbox" checked={brands.includes(b)} onChange={() => toggle(b)} className="accent-accent" />
                <span className="h-2 w-2 rounded-full" style={{ background: BRAND_COLORS[b] }} />
                {b}
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export function FilterBar({ brand = true, team = false }: { brand?: boolean; team?: boolean }) {
  const { range, presetId, presets, setRange, today, team: teamValue, setTeam } = useFilters()
  const { earliestDate } = useData()
  const hasTeams = useHasTeams()
  return (
    <div className="flex flex-wrap items-center gap-2">
      {team && hasTeams && (
        <Segmented
          value={teamValue}
          onChange={setTeam}
          options={[
            { value: 'all', label: 'All teams' },
            { value: 'Internal', label: 'Internal' },
            { value: 'Outsource', label: 'Outsource' },
          ]}
        />
      )}
      {brand && <BrandFilter />}
      <DateRangePicker value={range} presetId={presetId} presets={presets} min={earliestDate} max={today} today={today} onApply={setRange} />
    </div>
  )
}
