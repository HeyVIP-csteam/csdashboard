import clsx from 'clsx'
import { ArrowDown, ArrowUp, Search } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { inputClass } from './primitives'

export interface Column<T> {
  key: string
  header: string
  render: (row: T) => ReactNode
  /** Value used for sorting; null always sorts last. */
  sortValue?: (row: T) => number | string | null
  align?: 'left' | 'right'
  className?: string
}

export function DataTable<T>({ rows, columns, rowKey, defaultSort, searchable, searchText, empty = 'No rows', dense }: {
  rows: T[]
  columns: Column<T>[]
  rowKey: (row: T) => string
  defaultSort?: { key: string; dir: 'asc' | 'desc' }
  searchable?: boolean
  searchText?: (row: T) => string
  empty?: string
  dense?: boolean
}) {
  const [sort, setSort] = useState(defaultSort)
  const [q, setQ] = useState('')

  const shown = useMemo(() => {
    let out = rows
    if (searchable && q.trim() && searchText) {
      const needle = q.trim().toLowerCase()
      out = out.filter((r) => searchText(r).toLowerCase().includes(needle))
    }
    const col = sort && columns.find((c) => c.key === sort.key)
    if (col?.sortValue) {
      const dir = sort!.dir === 'asc' ? 1 : -1
      out = [...out].sort((a, b) => {
        const va = col.sortValue!(a)
        const vb = col.sortValue!(b)
        if (va === null && vb === null) return 0
        if (va === null) return 1
        if (vb === null) return -1
        return va < vb ? -dir : va > vb ? dir : 0
      })
    }
    return out
  }, [rows, columns, sort, q, searchable, searchText])

  return (
    <div>
      {searchable && (
        <div className="relative mb-3 max-w-xs">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" className={clsx(inputClass, 'pl-8')} aria-label="Search table" />
        </div>
      )}
      <div className="overflow-x-auto rounded-lg border border-line">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="bg-canvas/70">
              {columns.map((c) => {
                const active = sort?.key === c.key
                return (
                  <th key={c.key} scope="col" className={clsx('whitespace-nowrap border-b border-line px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-ink-3', c.align === 'right' ? 'text-right' : 'text-left')}>
                    {c.sortValue ? (
                      <button
                        className={clsx('inline-flex items-center gap-1 uppercase tracking-wide hover:text-ink', active && 'text-ink')}
                        onClick={() => setSort({ key: c.key, dir: active && sort!.dir === 'desc' ? 'asc' : 'desc' })}
                      >
                        {c.header}
                        {active && (sort!.dir === 'desc' ? <ArrowDown size={11} /> : <ArrowUp size={11} />)}
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-3 py-8 text-center text-xs text-ink-3">
                  {empty}
                </td>
              </tr>
            ) : (
              shown.map((r) => (
                <tr key={rowKey(r)} className="border-b border-line last:border-0 hover:bg-canvas/60">
                  {columns.map((c) => (
                    <td key={c.key} className={clsx('whitespace-nowrap px-3 tabular', dense ? 'py-1.5' : 'py-2.5', c.align === 'right' ? 'text-right' : 'text-left', c.className)}>
                      {c.render(r)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {searchable && <p className="mt-2 text-[11px] text-ink-3">{shown.length.toLocaleString()} rows</p>}
    </div>
  )
}
