import { CalendarDays, Bot, Database, FileText, LayoutDashboard, Settings, ShieldAlert, Tags, Users, UserCog, Activity } from 'lucide-react'
import type { ComponentType } from 'react'

export interface NavItem {
  path: string
  label: string
  icon: ComponentType<{ size?: number; className?: string }>
  /** Which global filters the page uses: 'all' = date + brand, 'date' = date only */
  filters?: 'all' | 'date'
  adminOnly?: boolean
}

export const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: 'Analytics',
    items: [
      { path: '/', label: 'Overview', icon: LayoutDashboard, filters: 'all' },
      { path: '/daily', label: 'Daily Report', icon: CalendarDays },
      { path: '/peaks', label: 'Chat Peaks & Valleys', icon: Activity, filters: 'all' },
      { path: '/automation', label: 'Automation', icon: Bot, filters: 'all' },
      { path: '/agents', label: 'Agent Performance', icon: Users, filters: 'date' },
      { path: '/qa', label: 'QA Mistakes', icon: ShieldAlert, filters: 'date' },
      { path: '/categories', label: 'Chat Categories', icon: Tags, filters: 'all' },
    ],
  },
  { group: 'Reporting', items: [{ path: '/reports', label: 'Management Reports', icon: FileText }] },
  {
    group: 'Administration',
    items: [
      { path: '/sources', label: 'Data Sources', icon: Database, adminOnly: true },
      { path: '/users', label: 'User Management', icon: UserCog, adminOnly: true },
      { path: '/settings', label: 'Settings', icon: Settings },
    ],
  },
]

export const ALL_ITEMS = NAV.flatMap((g) => g.items)
