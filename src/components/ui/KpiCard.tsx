import clsx from 'clsx'
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Hint } from './primitives'

export interface Delta {
  value: number | null
  /** 'pct' = relative change (0.12 → +12.0%), 'pts' = percentage points, 'sec' = seconds */
  unit: 'pct' | 'pts' | 'sec'
  /** true when a decrease is the good direction (e.g. response time) */
  lowerIsBetter?: boolean
  /** true when direction carries no good/bad meaning (e.g. volume) */
  neutral?: boolean
}

function deltaText(d: Delta, flat: boolean): string {
  const v = d.value as number
  const sign = flat ? '±' : v > 0 ? '+' : '−'
  const abs = Math.abs(v)
  if (d.unit === 'pct') return `${sign}${(abs * 100).toFixed(1)}%`
  if (d.unit === 'pts') return `${sign}${abs.toFixed(1)} pts`
  return `${sign}${abs.toFixed(0)}s`
}

export function DeltaChip({ delta, label = 'vs previous period' }: { delta: Delta; label?: string }) {
  if (delta.value === null) return <span className="text-[11px] text-ink-3">No comparable prior data</span>
  const v = delta.value
  // Treat changes that round to zero at display precision as flat
  const flat = delta.unit === 'sec' ? Math.abs(v) < 0.5 : delta.unit === 'pts' ? Math.abs(v) < 0.05 : Math.abs(v) < 0.0005
  const improving = delta.lowerIsBetter ? v < 0 : v > 0
  const tone = flat || delta.neutral ? 'text-ink-2' : improving ? 'text-good' : 'text-bad'
  const Icon = flat ? Minus : v > 0 ? ArrowUpRight : ArrowDownRight
  return (
    <span className="inline-flex items-center gap-1 text-[11px]">
      <span className={clsx('inline-flex items-center gap-0.5 whitespace-nowrap font-semibold tabular', tone)}>
        <Icon size={13} strokeWidth={2.5} aria-hidden />
        {deltaText(delta, flat)}
      </span>
      <span className="text-ink-3">{label}</span>
    </span>
  )
}

export function KpiCard({ label, value, hint, delta, sub, icon, to }: { label: string; value: string; hint?: string; delta?: Delta; sub?: ReactNode; icon?: ReactNode; to?: string }) {
  const isNA = value === 'N/A'
  const navigate = useNavigate()
  // A card with `to` is a link to the page with the detail behind this number.
  const linkProps = to
    ? {
        role: 'link' as const,
        tabIndex: 0,
        'aria-label': `${label}: ${value}. Open details`,
        onClick: () => navigate(to),
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            navigate(to)
          }
        },
      }
    : {}
  return (
    <div
      {...linkProps}
      className={clsx(
        'flex min-w-0 flex-col rounded-xl border border-line bg-surface p-4 shadow-card',
        to && 'cursor-pointer transition-[border-color,box-shadow,transform] hover:-translate-y-px hover:border-accent/40 hover:shadow-pop focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
      )}
    >
      <div className="flex items-center gap-1.5 text-xs font-medium text-ink-2">
        {icon && <span className="text-ink-3">{icon}</span>}
        <span className="truncate">{label}</span>
        {hint && <Hint text={hint} />}
      </div>
      <div className={clsx('mt-2 text-[26px] font-semibold leading-none tracking-tight tabular', isNA ? 'text-ink-3' : 'text-ink')}>{value}</div>
      <div className="mt-2.5 min-h-4">{delta ? <DeltaChip delta={delta} /> : sub}</div>
      {delta && sub && <div className="mt-1 text-[11px] text-ink-3">{sub}</div>}
    </div>
  )
}
