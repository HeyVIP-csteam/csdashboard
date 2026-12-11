import type { ReactNode } from 'react'
import type { Permission } from '../shared/permissions'
import { BrowserRouter, HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/layout/AppShell'
import { DataProvider } from './state/data'
import { PreferencesProvider } from './state/preferences'
import { FilterProvider } from './state/filters'
import { SessionProvider, useSession } from './state/session'
import { OverviewPage } from './modules/Overview'
import { DailyReportPage } from './modules/DailyReport'
import { PeaksPage } from './modules/Peaks'
import { AutomationPage } from './modules/Automation'
import { AgentsPage } from './modules/Agents'
import { QaPage } from './modules/Qa'
import { CategoriesPage } from './modules/Categories'
import { ReportsPage } from './modules/Reports'
import { DataSourcesPage } from './modules/DataSources'
import { UsersPage } from './modules/Users'
import { SettingsPage } from './modules/Settings'

// Hash routing is only used for static previews; production uses clean URLs via the Worker's SPA fallback.
const Router = import.meta.env.VITE_HASH_ROUTER === '1' ? HashRouter : BrowserRouter

function RequirePermission({ permission, children }: { permission: Permission; children: ReactNode }) {
  const { can } = useSession()
  return can(permission) ? children : <Navigate to="/" replace />
}

export function App() {
  return (
    <PreferencesProvider>
    <SessionProvider>
      <DataProvider>
        <FilterProvider>
          <Router>
            <AppShell>
              <Routes>
                <Route path="/" element={<OverviewPage />} />
                <Route path="/daily" element={<DailyReportPage />} />
                <Route path="/peaks" element={<PeaksPage />} />
                <Route path="/automation" element={<AutomationPage />} />
                <Route path="/agents" element={<AgentsPage />} />
                <Route path="/qa" element={<QaPage />} />
                <Route path="/categories" element={<CategoriesPage />} />
                <Route path="/reports" element={<ReportsPage />} />
                <Route path="/sources" element={<RequirePermission permission="manageSources"><DataSourcesPage /></RequirePermission>} />
                <Route path="/users" element={<RequirePermission permission="manageUsers"><UsersPage /></RequirePermission>} />
                <Route path="/settings" element={<RequirePermission permission="manageSettings"><SettingsPage /></RequirePermission>} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </AppShell>
          </Router>
        </FilterProvider>
      </DataProvider>
    </SessionProvider>
    </PreferencesProvider>
  )
}
