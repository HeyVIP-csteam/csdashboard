/**
 * Roles and permissions — the single definition used by the UI (what to show)
 * and, from Phase 7, by the Worker API (what to allow). The API is the real
 * enforcement point; the UI only mirrors it.
 */
import type { Role } from './types'

export const PERMISSIONS = {
  viewDashboard: 'View all dashboard modules',
  useFilters: 'Apply date and brand filters',
  generateReports: 'Generate and download management reports',
  manageSources: 'Manage Google Sheets connections and column mapping',
  runSync: 'Configure synchronisation and refresh data',
  viewLogs: 'View system and sync logs',
  manageUsers: 'Manage users',
  manageSettings: 'Change system settings (branding, timezone, defaults)',
} as const

export type Permission = keyof typeof PERMISSIONS

const ADMIN: Permission[] = ['viewDashboard', 'useFilters', 'generateReports', 'manageSources', 'runSync', 'viewLogs']

export const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  owner: new Set(Object.keys(PERMISSIONS) as Permission[]),
  admin: new Set(ADMIN),
}

export const ROLE_LABELS: Record<Role, string> = { owner: 'Owner', admin: 'Admin' }

export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission)
}
