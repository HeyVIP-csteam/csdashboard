import clsx from 'clsx'
import { BarChart3, FlaskConical, Menu, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { REPORTING_TZ_LABEL } from '../../../shared/dates'
import { ROLE_LABELS } from '../../../shared/permissions'
import type { Role } from '../../../shared/types'
import { useData } from '../../state/data'
import { useSession } from '../../state/session'
import { FilterBar } from './FilterBar'
import { FreshnessBadge } from './FreshnessBadge'
import { ALL_ITEMS, NAV } from './nav'

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { can, role, setPreviewRole } = useSession()
  return (
    <div className="flex h-full flex-col bg-navy-900 text-navy-300">
      <div className="flex items-center gap-2.5 px-5 pb-6 pt-5">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white">
          <BarChart3 size={17} />
        </div>
        <div className="leading-tight">
          <div className="text-[13px] font-semibold text-white">CS Intelligence</div>
          <div className="text-[11px] text-navy-300">INR · Customer Service</div>
        </div>
      </div>
      <nav className="flex-1 space-y-6 overflow-y-auto px-3 pb-6" aria-label="Main">
        {NAV.map((g) => {
          const items = g.items.filter((i) => !i.requires || can(i.requires))
          if (!items.length) return null
          return (
            <div key={g.group}>
              <div className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-navy-300/60">{g.group}</div>
              <ul className="space-y-0.5">
                {items.map((item) => (
                  <li key={item.path}>
                    <NavLink
                      to={item.path}
                      end={item.path === '/'}
                      onClick={onNavigate}
                      className={({ isActive }) =>
                        clsx(
                          'flex items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-[13px] transition-colors',
                          isActive ? 'bg-white/10 font-medium text-white' : 'hover:bg-white/5 hover:text-white',
                        )
                      }
                    >
                      <item.icon size={16} className="shrink-0 opacity-90" />
                      {item.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </nav>
      <div className="space-y-3 border-t border-white/10 px-5 py-4 text-[11px]">
        <div>
          <div className="mb-1.5 text-navy-300/70">Preview as (until sign-in, Phase 7)</div>
          <div role="radiogroup" className="inline-flex rounded-lg bg-white/5 p-0.5">
            {(['owner', 'admin'] as Role[]).map((r) => (
              <button
                key={r}
                role="radio"
                aria-checked={role === r}
                onClick={() => setPreviewRole(r)}
                className={clsx('rounded-md px-2.5 py-1 font-medium transition-colors', role === r ? 'bg-white text-navy-900' : 'text-navy-300 hover:text-white')}
              >
                {ROLE_LABELS[r]}
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="text-navy-300/70">Reporting timezone</div>
          <div className="font-medium text-white/90">{REPORTING_TZ_LABEL}</div>
        </div>
      </div>
    </div>
  )
}

function DemoBanner() {
  return (
    <div role="status" className="flex items-center gap-2 border-b border-warn/20 bg-warn-soft px-6 py-2 text-xs text-warn">
      <FlaskConical size={14} className="shrink-0" />
      <span>
        <strong className="font-semibold">Demo data.</strong> All numbers and names on this screen are generated for development and are not real INR figures. Real data appears once the Google Sheets are connected (Phase 3).
      </span>
    </div>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const { isDemo } = useData()
  const current = ALL_ITEMS.find((i) => (i.path === '/' ? pathname === '/' : pathname.startsWith(i.path)))

  useEffect(() => setOpen(false), [pathname])

  return (
    <div className="flex h-full">
      <aside className="hidden w-60 shrink-0 lg:block">
        <div className="fixed inset-y-0 w-60">
          <Sidebar />
        </div>
      </aside>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-navy-950/50" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-64 shadow-pop">
            <Sidebar onNavigate={() => setOpen(false)} />
          </div>
          <button className="absolute left-[17rem] top-4 rounded-full bg-white p-1.5 text-ink" onClick={() => setOpen(false)} aria-label="Close menu">
            <X size={16} />
          </button>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 border-b border-line bg-surface/90 backdrop-blur">
          <div className="flex flex-wrap items-center gap-3 px-4 py-2.5 sm:px-6">
            <button className="rounded-lg p-1.5 text-ink-2 hover:bg-canvas lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
              <Menu size={18} />
            </button>
            <div className="mr-auto text-[13px] font-medium text-ink">{current?.label}</div>
            {current?.filters && <FilterBar brand={current.filters === 'all'} />}
            <FreshnessBadge />
          </div>
          {isDemo && <DemoBanner />}
        </header>
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:py-8">{children}</main>
      </div>
    </div>
  )
}
