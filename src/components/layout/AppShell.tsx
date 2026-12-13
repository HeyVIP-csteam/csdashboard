import clsx from 'clsx'
import { Database, Loader2, Menu, RefreshCw, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { useSession } from '../../state/session'
import { FilterBar } from './FilterBar'
import { FreshnessBadge } from './FreshnessBadge'
import { SheetCoverageBanner } from './SheetCoverageBanner'
import { IdleWarning } from './IdleWarning'
import { TopBarControls } from './TopBar'
import { ALL_ITEMS, NAV } from './nav'
import { useData } from '../../state/data'

const ANALYTICS_PATHS = new Set(NAV.find((g) => g.group === 'Analytics')!.items.map((i) => i.path))

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { can } = useSession()
  return (
    <div className="flex h-full flex-col bg-navy-900 text-navy-300">
      <div className="mb-5 flex h-[65px] shrink-0 items-center gap-2 border-b border-white/20 px-5">
        <img src={`${import.meta.env.BASE_URL}heyvip-logo.webp`} alt="HeyVIP" className="h-9 w-auto" />
        <span className="h-5 w-px bg-white/20" aria-hidden />
        <span className="text-[13px] font-semibold tracking-wide text-white">Dashboard</span>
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

/** Shown on analytics pages until Google Sheets data has been synced. */
function NoDataState() {
  const { can } = useSession()
  const { refresh, syncing, dataset } = useData()
  const err = dataset.freshness.lastError
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line-strong bg-surface px-6 py-20 text-center">
      <Database size={28} className="mb-3 text-ink-3" />
      <p className="text-[15px] font-semibold text-ink">No data yet</p>
      {err ? <p className="mt-1 max-w-xl text-[13px] text-bad">{err}</p> : <p className="mt-1 text-[13px] text-ink-3">Connect the Google Sheets in Data Sources, then press Refresh.</p>}
      <div className="mt-5 flex gap-2">
        {can('runSync') && (
          <button
            onClick={refresh}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-[13px] font-semibold text-white shadow-sm hover:bg-accent-strong disabled:opacity-60"
          >
            <RefreshCw size={14} className={syncing ? 'animate-spin' : undefined} /> {syncing ? 'Refreshing…' : 'Refresh now'}
          </button>
        )}
        {can('manageSources') && (
          <Link to="/sources" className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-4 py-2 text-[13px] font-semibold text-ink hover:bg-canvas">
            <Database size={14} /> Data Sources
          </Link>
        )}
      </div>
    </div>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const { isEmpty, loading } = useData()
  const current = ALL_ITEMS.find((i) => (i.path === '/' ? pathname === '/' : pathname.startsWith(i.path)))

  useEffect(() => setOpen(false), [pathname])
  const showEmpty = isEmpty && !loading && !!current && ANALYTICS_PATHS.has(current.path)
  const showLoading = loading && !!current && ANALYTICS_PATHS.has(current.path)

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
              {current?.filters && !showEmpty && !showLoading && <FilterBar brand={current.filters === 'all'} team={!!current.team} />}
            </div>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:py-8">
          <SheetCoverageBanner />
          {showLoading ? (
            <div className="flex items-center justify-center gap-2 py-24 text-xs text-ink-3">
              <Loader2 size={16} className="animate-spin" /> Loading data…
            </div>
          ) : showEmpty ? (
            <NoDataState />
          ) : (
            children
          )}
        </main>
      </div>
      <IdleWarning />
    </div>
  )
}
