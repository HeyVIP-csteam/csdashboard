import { CalendarDays, Bot, Database, FileText, LayoutDashboard, Settings, ShieldAlert, Users, UserCog, Activity, Workflow } from 'lucide-react'
import type { ComponentType } from 'react'
import type { Permission } from '../../../shared/permissions'

export interface NavItem {
  path: string
  label: string
  icon: ComponentType<{ size?: number; className?: string }>
  /** Which global filters the page uses: 'all' = date + brand, 'date' = date only */
  filters?: 'all' | 'date'
  /** Shows the Internal / Outsource team choice (pages with agent or QA figures) */
  team?: boolean
  /** Permission needed to see the page */
  requires?: Permission
}

export const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: 'Analytics',
    items: [
      { path: '/', label: 'Overview', icon: LayoutDashboard, filters: 'all', team: true },
      { path: '/daily', label: 'Daily Report', icon: CalendarDays },
      { path: '/peaks', label: 'Chat Peaks & Valleys', icon: Activity, filters: 'all' },
      { path: '/automation', label: 'Automation', icon: Bot, filters: 'all' },
      { path: '/sla', label: 'SLA Performance', icon: Users, filters: 'date', team: true },
      { path: '/qa', label: 'QA Mistakes', icon: ShieldAlert, filters: 'date', team: true },
    ],
  },
  { group: 'Reporting', items: [{ path: '/reports', label: 'Management Reports', icon: FileText }] },
  {
    group: 'Administration',
    items: [
      { path: '/sources', label: 'Data Sources', icon: Database, requires: 'manageSources' },
      { path: '/icx', label: 'ICX Automation', icon: Workflow, requires: 'manageIcx' },
      { path: '/users', label: 'User Management', icon: UserCog, requires: 'manageUsers' },
      { path: '/settings', label: 'Settings', icon: Settings, requires: 'manageSettings' },
    ],
  },
]

export const ALL_ITEMS = NAV.flatMap((g) => g.items)
