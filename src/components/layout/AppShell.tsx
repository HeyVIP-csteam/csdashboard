import clsx from 'clsx'
import { BarChart3, Menu, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { useSession } from '../../state/session'
import { FilterBar } from './FilterBar'
import { FreshnessBadge } from './FreshnessBadge'
import { TopBarControls } from './TopBar'
import { ALL_ITEMS, NAV } from './nav'

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { can } = useSession()
  return (
    <div className="flex h-full flex-col bg-navy-900 text-navy-300">
      <div className="flex items-center gap-2.5 px-5 pb-6 pt-5">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white">
          <BarChart3 size={17} />
        </div>
        <div className="text-[13px] font-semibold leading-tight tracking-wide text-white">HeyVIP CS TEAM REPORT</div>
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
    </div>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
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
        <header className="sticky top-0 z-20 border-b border-line bg-surface">
          <div className="flex items-center gap-3 px-4 py-2.5 sm:px-6">
            <button className="rounded-lg p-1.5 text-ink-2 hover:bg-canvas lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
              <Menu size={18} />
            </button>
            <div className="mr-auto min-w-0 truncate text-[15px] font-semibold text-ink">{current?.label}</div>
            <TopBarControls />
          </div>
          <div className="flex min-h-[52px] flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2 sm:px-6">
            <FreshnessBadge />
            <div className="flex flex-wrap items-center gap-2">
              <div id="page-toolbar" className="contents" />
              {current?.filters && <FilterBar brand={current.filters === 'all'} />}
            </div>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:py-8">{children}</main>
      </div>
    </div>
  )
}
