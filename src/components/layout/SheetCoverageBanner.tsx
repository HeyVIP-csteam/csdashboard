import { CircleAlert, Database, TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { MONTH_ABBR, type SheetCoverage } from '../../../shared/icx'
import { api } from '../../lib/api'
import { useSession } from '../../state/session'

const KIND = { chat_report: 'Daily chat report', skill_report: 'Skill report' } as const
const TEAM = { all: '', internal: ' (Internal)', outsource: ' (Outsource)' } as const

const fmtDay = (d: string) => `${+d.slice(8)} ${MONTH_ABBR[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`
const fmtWeek = (k: string) => {
  const [y, m, w] = k.split('-').map(Number)
  return `${MONTH_ABBR[m - 1]} Week ${w}, ${y}`
}

/**
 * Tells Owners and Admins when ICX Automation needs a Google Sheet that is not connected in
 * Data Sources (e.g. the 2027 sheets in January 2027). Nothing is written for that year until
 * the sheet is added; the waiting days and weeks are then filled in by the next automatic run.
 */
export function SheetCoverageBanner() {
  const { can } = useSession()
  const { pathname } = useLocation()
  const [cov, setCov] = useState<SheetCoverage | null>(null)
  const allowed = can('manageSources')

  useEffect(() => {
    if (!allowed) return
    let alive = true
    api<SheetCoverage>('/api/icx/coverage')
      .then((c) => alive && setCov(c))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [allowed, pathname])

  if (!allowed || !cov || !cov.items.length) return null
  const missing = cov.items.filter((i) => i.level === 'missing')
  const upcoming = cov.items.filter((i) => i.level === 'upcoming')
  const list = (items: SheetCoverage['items']) => items.map((i) => `${KIND[i.kind]}${TEAM[i.team]} ${i.year}`).join(', ')
  const waiting = [cov.waitingDaily && `Daily chat report from ${fmtDay(cov.waitingDaily)}`, cov.waitingWeek && `Skill report from ${fmtWeek(cov.waitingWeek)}`].filter(Boolean).join(' · ')

  return (
    <div className="mb-5 space-y-2">
      {missing.length > 0 && (
        <div role="alert" className="flex flex-wrap items-start gap-x-3 gap-y-2 rounded-xl border border-bad/30 bg-bad-soft px-4 py-3 text-[13px] text-bad">
          <CircleAlert size={16} className="mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Google Sheet not connected: {list(missing)}</p>
            <p className="mt-0.5 text-xs">
              ICX Automation writes nothing for this year until the sheet is added in Data Sources (with the right year, shared as Editor).
              {waiting ? ` Waiting: ${waiting} — filled in by the next automatic run once connected.` : ''}
            </p>
          </div>
          <Link to="/sources" className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-bad/30 bg-surface px-3 py-1.5 text-xs font-semibold text-bad hover:bg-canvas">
            <Database size={13} /> Data Sources
          </Link>
        </div>
      )}
      {upcoming.length > 0 && (
        <div className="flex flex-wrap items-start gap-x-3 gap-y-2 rounded-xl border border-warn/30 bg-warn-soft px-4 py-3 text-[13px] text-warn">
          <TriangleAlert size={16} className="mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Next year’s Google Sheets are not connected yet: {list(upcoming)}</p>
            <p className="mt-0.5 text-xs">Add them in Data Sources before 1 January so ICX Automation can keep writing without a gap.</p>
          </div>
          <Link to="/sources" className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-warn/30 bg-surface px-3 py-1.5 text-xs font-semibold text-warn hover:bg-canvas">
            <Database size={13} /> Data Sources
          </Link>
        </div>
      )}
    </div>
  )
}
