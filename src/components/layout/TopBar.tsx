import clsx from 'clsx'
import { CalendarDays, Check, ChevronDown, Moon, Settings as SettingsIcon, Sun } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ROLE_LABELS } from '../../../shared/permissions'
import type { Role } from '../../../shared/types'
import { AUTO_READ_INTERVAL_MS, useData } from '../../state/data'
import { CLOCK_ZONES, usePreferences } from '../../state/preferences'
import { useSession } from '../../state/session'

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

function useNow(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])
  return now
}

const shell = 'flex h-11 items-center rounded-xl border border-line bg-surface'

function DateCard({ now, zone }: { now: Date; zone: string }) {
  const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: zone }).format(now)
  const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: zone }).format(now)
  return (
    <div className={clsx(shell, 'hidden gap-2.5 px-3 xl:flex')}>
      <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent-soft text-accent">
        <CalendarDays size={15} />
      </div>
      <div className="leading-tight">
        <div className="text-[11px] text-ink-3">{weekday}</div>
        <div className="text-[13px] font-semibold text-ink">{date}</div>
      </div>
    </div>
  )
}

function ClockCard({ now }: { now: Date }) {
  const { clockZone, setClockZone } = usePreferences()
  const { open, setOpen, ref } = usePopover()
  const zone = CLOCK_ZONES.find((z) => z.id === clockZone)!
  const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: clockZone }).format(now)
  return (
    <div className="relative hidden md:block" ref={ref}>
      <div className={clsx(shell, 'overflow-hidden')}>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Clock timezone" className="flex h-full items-center gap-1.5 border-r border-line px-3 text-xs font-medium text-ink-2 hover:bg-canvas">
          {zone.label}
          <ChevronDown size={13} className={clsx('text-ink-3 transition-transform', open && 'rotate-180')} />
        </button>
        <div className="px-3.5 text-[17px] font-semibold tracking-tight text-ink tabular" aria-live="off">
          {time}
        </div>
      </div>
      {open && (
        <div className="absolute right-0 top-12 z-40 w-60 overflow-hidden rounded-xl border border-line bg-surface shadow-pop">
          <div className="p-1.5">
            {CLOCK_ZONES.map((z) => (
              <button
                key={z.id}
                type="button"
                onClick={() => {
                  setClockZone(z.id)
                  setOpen(false)
                }}
                className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-[13px] text-ink hover:bg-canvas"
              >
                {z.label}
                {z.id === clockZone && <Check size={14} className="text-accent" />}
              </button>
            ))}
          </div>
          <p className="border-t border-line px-3 py-2 text-[11px] text-ink-3">Changes the clock only. All data and reports use GMT+8.</p>
        </div>
      )}
    </div>
  )
}

function AutoReading() {
  const { autoReading, setAutoReading } = usePreferences()
  const { lastChecked, checking } = useData()
  const minutes = AUTO_READ_INTERVAL_MS / 60000
  const checked = lastChecked ? new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Taipei' }).format(new Date(lastChecked)) : null
  return (
    <button
      type="button"
      role="switch"
      aria-checked={autoReading}
      onClick={() => setAutoReading(!autoReading)}
      title={autoReading ? `Checking for newly synced data every ${minutes} minutes${checked ? ` · last check ${checked} GMT+8` : ''}` : 'Auto reading is off — data refreshes only when you reload'}
      className={clsx(shell, 'gap-2 px-3 text-xs font-medium transition-colors', autoReading ? 'border-good/30 bg-good-soft text-good' : 'text-ink-2 hover:bg-canvas')}
    >
      <span className={clsx('h-2 w-2 rounded-full', autoReading ? 'bg-good' : 'bg-ink-3', autoReading && checking && 'animate-pulse')} />
      <span className="hidden sm:inline">Auto reading</span>
      <span className={clsx('rounded-md px-1.5 py-0.5 text-[10px] font-bold', autoReading ? 'bg-good text-white' : 'bg-line-strong text-ink-2')}>{autoReading ? 'ON' : 'OFF'}</span>
    </button>
  )
}

function ThemeToggle() {
  const { theme, setTheme } = usePreferences()
  const dark = theme === 'dark'
  return (
    <button type="button" onClick={() => setTheme(dark ? 'light' : 'dark')} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} title={dark ? 'Light mode' : 'Dark mode'} className={clsx(shell, 'w-11 justify-center text-ink-2 hover:bg-canvas hover:text-ink')}>
      {dark ? <Sun size={16} /> : <Moon size={16} />}
    </button>
  )
}

function UserMenu() {
  const { role, name, can, setPreviewRole } = useSession()
  const { open, setOpen, ref } = usePopover()
  const initial = name.trim().charAt(0).toUpperCase()
  const Item = ({ children, onClick, active }: { children: ReactNode; onClick: () => void; active?: boolean }) => (
    <button type="button" onClick={onClick} className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-[13px] text-ink hover:bg-canvas">
      {children}
      {active && <Check size={14} className="text-accent" />}
    </button>
  )
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="menu" className={clsx(shell, 'gap-2.5 pl-1.5 pr-2.5 hover:bg-canvas sm:pr-3')}>
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-[13px] font-bold text-white">{initial}</span>
        <span className="hidden text-left leading-tight sm:block">
          <span className="block max-w-44 truncate text-[13px] font-semibold text-ink">{name}</span>
          <span className="block text-[11px] font-medium text-accent">{ROLE_LABELS[role]}</span>
        </span>
        <ChevronDown size={14} className={clsx('text-ink-3 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-12 z-40 w-64 overflow-hidden rounded-xl border border-line bg-surface shadow-pop">
          <div className="border-b border-line px-3.5 py-3">
            <div className="text-[13px] font-semibold text-ink">{name}</div>
            <div className="text-[11px] text-ink-3">Sign-in arrives in Phase 7</div>
          </div>
          <div className="p-1.5">
            <div className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-3">Preview as</div>
            {(['owner', 'admin'] as Role[]).map((r) => (
              <Item
                key={r}
                active={role === r}
                onClick={() => {
                  setPreviewRole(r)
                  setOpen(false)
                }}
              >
                {ROLE_LABELS[r]}
              </Item>
            ))}
          </div>
          {can('manageSettings') && (
            <div className="border-t border-line p-1.5">
              <Link to="/settings" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-md px-2.5 py-2 text-[13px] text-ink hover:bg-canvas">
                <SettingsIcon size={14} className="text-ink-3" /> Settings
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function TopBarControls() {
  const now = useNow()
  const { clockZone } = usePreferences()
  return (
    <div className="flex items-center gap-2">
      <DateCard now={now} zone={clockZone} />
      <ClockCard now={now} />
      <AutoReading />
      <ThemeToggle />
      <UserMenu />
    </div>
  )
}
