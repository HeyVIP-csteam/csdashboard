/**
 * Workspace settings an Owner can change in Settings. Stored in D1 (settings
 * table, key "app"); every page and the sync engine read the same values.
 */

export type DefaultRange = 'last7' | 'last30' | 'thisMonth' | 'lastMonth' | 'ytd'

export interface AppSettings {
  /** SLA targets in seconds: an agent meets a target when the value is at or below it. */
  slaTargets: { frtSec: number; mrtSec: number; ahtSec: number }
  /** Containment (bot-only share) target, 0–1. */
  containmentTarget: number
  /** Minutes before a sheet is re-read automatically when someone opens the dashboard; 0 = only on Refresh. */
  autoSyncMinutes: number
  /** Date range the analytics pages open with. */
  defaultRange: DefaultRange
  /** Minutes without any activity (mouse, keyboard, touch) before a user is signed out. */
  idleSignOutMinutes: number
}

export const DEFAULT_SETTINGS: AppSettings = {
  slaTargets: { frtSec: 60, mrtSec: 120, ahtSec: 360 },
  containmentTarget: 0.5,
  autoSyncMinutes: 60,
  defaultRange: 'last30',
  idleSignOutMinutes: 60,
}

export const DEFAULT_RANGE_LABELS: Record<DefaultRange, string> = {
  last7: 'Last 7 days',
  last30: 'Last 30 days',
  thisMonth: 'This month',
  lastMonth: 'Last month',
  ytd: 'Year to date',
}

export const AUTO_SYNC_OPTIONS = [
  { value: 30, label: 'Every 30 minutes' },
  { value: 60, label: 'Every hour' },
  { value: 120, label: 'Every 2 hours' },
  { value: 240, label: 'Every 4 hours' },
  { value: 0, label: 'Only when Refresh is pressed' },
] as const

export const IDLE_SIGN_OUT_OPTIONS = [
  { value: 15, label: '15 minutes' },
  { value: 30, label: '30 minutes' },
  { value: 60, label: '1 hour' },
  { value: 120, label: '2 hours' },
  { value: 240, label: '4 hours' },
  { value: 480, label: '8 hours' },
] as const

export type SettingsErrors = Partial<Record<'frtSec' | 'mrtSec' | 'ahtSec' | 'containmentTarget' | 'autoSyncMinutes' | 'defaultRange' | 'idleSignOutMinutes', string>>

const isInt = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max

export function validateSettings(input: unknown): { ok: true; value: AppSettings } | { ok: false; errors: SettingsErrors } {
  const i = (input ?? {}) as Partial<AppSettings>
  const t = (i.slaTargets ?? {}) as Partial<AppSettings['slaTargets']>
  const errors: SettingsErrors = {}
  if (!isInt(t.frtSec, 1, 3600)) errors.frtSec = 'Enter 1–3600 seconds'
  if (!isInt(t.mrtSec, 1, 3600)) errors.mrtSec = 'Enter 1–3600 seconds'
  if (!isInt(t.ahtSec, 1, 7200)) errors.ahtSec = 'Enter 1–7200 seconds'
  if (typeof i.containmentTarget !== 'number' || !(i.containmentTarget > 0 && i.containmentTarget < 1)) errors.containmentTarget = 'Enter 1–99%'
  if (!AUTO_SYNC_OPTIONS.some((o) => o.value === i.autoSyncMinutes)) errors.autoSyncMinutes = 'Choose an option'
  if (!i.defaultRange || !(i.defaultRange in DEFAULT_RANGE_LABELS)) errors.defaultRange = 'Choose a range'
  if (!IDLE_SIGN_OUT_OPTIONS.some((o) => o.value === i.idleSignOutMinutes)) errors.idleSignOutMinutes = 'Choose an option'
  if (Object.keys(errors).length) return { ok: false, errors }
  return {
    ok: true,
    value: {
      slaTargets: { frtSec: t.frtSec!, mrtSec: t.mrtSec!, ahtSec: t.ahtSec! },
      containmentTarget: i.containmentTarget!,
      autoSyncMinutes: i.autoSyncMinutes!,
      defaultRange: i.defaultRange!,
      idleSignOutMinutes: i.idleSignOutMinutes!,
    },
  }
}

/** Stored settings merged over the defaults, so a setting added later still has a value. */
export function withDefaults(stored: unknown): AppSettings {
  const s = (stored ?? {}) as Partial<AppSettings>
  const merged = { ...DEFAULT_SETTINGS, ...s, slaTargets: { ...DEFAULT_SETTINGS.slaTargets, ...(s.slaTargets ?? {}) } }
  const v = validateSettings(merged)
  return v.ok ? v.value : DEFAULT_SETTINGS
}
