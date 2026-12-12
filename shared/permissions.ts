/**
 * Roles and permissions — the single definition used by the UI (what to show)
 * and by the Worker API (what to allow). The API is the real
 * enforcement point; the UI only mirrors it.
 */
import type { Role } from './types'

export const PERMISSIONS = {
  viewDashboard: 'View all analytics pages',
  useFilters: 'Use date, brand and team filters',
  generateReports: 'Create, download and print management reports',
  manageSources: 'Add, change and remove Google Sheets in Data Sources',
  runSync: 'Refresh data from Google Sheets',
  viewLogs: 'View sync history',
  manageUsers: 'Add users, change roles, disable or remove users',
  manageSettings: 'Change Settings (SLA targets, containment target, automatic refresh, default date range)',
  manageIcx: 'Run ICX Automation and change its login, schedule and settings',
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
