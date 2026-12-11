import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { fmtCompact } from '../../lib/format'

export interface SeriesDef {
  key: string
  label: string
  color: string
}

/** Categorical colours in validated fixed order. Assign by entity, never by rank. */
export const SERIES = {
  agent: 'var(--color-s1)',
  bot: 'var(--color-s2)',
  total: 'var(--color-ink)',
}
export const BRAND_COLORS: Record<string, string> = {
  CX: 'var(--color-s1)',
  MP: 'var(--color-s2)',
  BJ: 'var(--color-s3)',
  BV: 'var(--color-s4)',
  Welcome: 'var(--color-s5)',
}

type Fmt = (v: number | null) => string

interface TooltipRow {
  dataKey?: string | number
  value?: number | string | null
  color?: string
  name?: string
}

function ChartTooltip({ active, payload, label, series, valueFormat, labelFormat }: {
  active?: boolean
  payload?: TooltipRow[]
  label?: string | number
  series: SeriesDef[]
  valueFormat: Fmt
  labelFormat?: (l: string) => string
}) {
  if (!active || !payload?.length) return null
  return (
    <div className="min-w-40 rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-pop">
      <div className="mb-1.5 font-medium text-ink">{labelFormat ? labelFormat(String(label)) : label}</div>
      {series.map((s) => {
        const row = payload.find((p) => p.dataKey === s.key)
        const v = row?.value
        return (
          <div key={s.key} className="flex items-center justify-between gap-4 py-0.5">
            <span className="flex items-center gap-1.5 text-ink-2">
              <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
              {s.label}
            </span>
            <span className="font-medium text-ink tabular">{valueFormat(typeof v === 'number' ? v : null)}</span>
          </div>
        )
      })}
    </div>
  )
}

export function Legend({ series }: { series: SeriesDef[] }) {
  if (series.length < 2) return null
  return (
    <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1">
      {series.map((s) => (
        <span key={s.key} className="flex items-center gap-1.5 text-[11px] text-ink-2">
          <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
          {s.label}
        </span>
      ))}
    </div>
  )
}

export function TrendChart<T extends object>({ data, xKey, series, height = 260, valueFormat = fmtCompact, axisFormat = fmtCompact, xFormat, labelFormat }: {
  data: T[]
  xKey: keyof T & string
  series: SeriesDef[]
  height?: number
  valueFormat?: Fmt
  axisFormat?: Fmt
  xFormat?: (v: string) => string
  labelFormat?: (l: string) => string
}) {
  return (
    <div>
      <Legend series={series} />
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={data as object[]} margin={{ top: 6, right: 8, bottom: 0, left: -8 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey={xKey as string} tickLine={false} axisLine={false} tickFormatter={xFormat} minTickGap={24} />
          <YAxis tickLine={false} axisLine={false} tickFormatter={(v) => axisFormat(v)} width={52} />
          <Tooltip cursor={{ stroke: 'var(--color-line-strong)', strokeWidth: 1 }} content={(p) => <ChartTooltip {...(p as object)} series={series} valueFormat={valueFormat} labelFormat={labelFormat} />} />
          {series.map((s) => (
            <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: '#fff' }} connectNulls={false} isAnimationActive={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

export function StackedBars<T extends object>({ data, xKey, series, height = 260, valueFormat = fmtCompact, xFormat, labelFormat, stacked = true }: {
  data: T[]
  xKey: keyof T & string
  series: SeriesDef[]
  height?: number
  valueFormat?: Fmt
  xFormat?: (v: string) => string
  labelFormat?: (l: string) => string
  stacked?: boolean
}) {
  return (
    <div>
      <Legend series={series} />
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data as object[]} margin={{ top: 6, right: 8, bottom: 0, left: -8 }} barCategoryGap="28%">
          <CartesianGrid vertical={false} />
          <XAxis dataKey={xKey as string} tickLine={false} axisLine={false} tickFormatter={xFormat} />
          <YAxis tickLine={false} axisLine={false} tickFormatter={(v) => fmtCompact(v)} width={52} />
          <Tooltip cursor={{ fill: 'rgba(15,23,42,0.04)' }} content={(p) => <ChartTooltip {...(p as object)} series={series} valueFormat={valueFormat} labelFormat={labelFormat} />} />
          {series.map((s, i) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.label}
              stackId={stacked ? 'a' : undefined}
              fill={s.color}
              stroke="#fff"
              strokeWidth={stacked ? 1 : 0}
              radius={!stacked || i === series.length - 1 ? [4, 4, 0, 0] : 0}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

/** Horizontal ranked bars in plain HTML — readable labels, no axis clutter. */
export function BarList({ items, format, color = 'var(--color-s1)' }: { items: { label: string; value: number | null; note?: string; color?: string }[]; format: Fmt; color?: string }) {
  const max = Math.max(0, ...items.map((i) => i.value ?? 0))
  return (
    <ul className="space-y-2.5">
      {items.map((i) => (
        <li key={i.label} className="group">
          <div className="mb-1 flex items-baseline justify-between gap-3 text-xs">
            <span className="truncate text-ink-2">{i.label}</span>
            <span className="shrink-0 font-medium text-ink tabular">
              {format(i.value)}
              {i.note && <span className="ml-1.5 font-normal text-ink-3">{i.note}</span>}
            </span>
          </div>
          <div className="h-2 rounded-full bg-canvas">
            <div className="h-2 rounded-full transition-[width]" style={{ width: max > 0 && i.value ? `${Math.max(1.5, (i.value / max) * 100)}%` : 0, background: i.color ?? color }} />
          </div>
        </li>
      ))}
    </ul>
  )
}
