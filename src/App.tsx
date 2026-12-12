import type { ReactNode } from 'react'
import type { Permission } from '../shared/permissions'
import { BrowserRouter, HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/layout/AppShell'
import { DataProvider, TeamScope } from './state/data'
import { PreferencesProvider } from './state/preferences'
import { FilterProvider } from './state/filters'
import { SettingsProvider, useSettings } from './state/settings'
import { SessionProvider, useSession } from './state/session'
import { InvitePage, LoadingScreen, LoginPage, SetupPage } from './modules/AuthPages'
import { OverviewPage } from './modules/Overview'
import { DailyReportPage } from './modules/DailyReport'
import { PeaksPage } from './modules/Peaks'
import { AutomationPage } from './modules/Automation'
import { SlaPage } from './modules/Sla'
import { QaPage } from './modules/Qa'
import { ReportsPage } from './modules/Reports'
import { DataSourcesPage } from './modules/DataSources'
import { UsersPage } from './modules/Users'
import { SettingsPage } from './modules/Settings'
import { IcxAutomationPage } from './modules/IcxAutomation'

// Hash routing is only used for static previews; production uses clean URLs via the SPA fallback.
const Router = import.meta.env.VITE_HASH_ROUTER === '1' ? HashRouter : BrowserRouter

function RequirePermission({ permission, children }: { permission: Permission; children: ReactNode }) {
  const { can } = useSession()
  return can(permission) ? children : <Navigate to="/" replace />
}

/** Shows setup, sign-in or the dashboard depending on the session. */
/** Filters remount when settings change, so the default range and targets apply at once. */
function SettingsKeyedFilters({ children }: { children: ReactNode }) {
  const { version, settings } = useSettings()
  return (
    <FilterProvider key={version} defaultRange={settings.defaultRange}>
      {children}
    </FilterProvider>
  )
}

function Gate() {
  const { mode } = useSession()
  if (mode === 'loading') return <LoadingScreen />
  if (mode === 'setup') return <SetupPage />
  if (mode === 'signedOut') return <LoginPage />
  return (
    <SettingsProvider>
      <DataProvider>
        <SettingsKeyedFilters>
          <TeamScope>
            <AppShell>
              <Routes>
                <Route path="/" element={<OverviewPage />} />
                <Route path="/daily" element={<DailyReportPage />} />
                <Route path="/peaks" element={<PeaksPage />} />
                <Route path="/automation" element={<AutomationPage />} />
                <Route path="/sla" element={<SlaPage />} />
                <Route path="/agents" element={<Navigate to="/sla" replace />} />
                <Route path="/qa" element={<QaPage />} />
                <Route path="/reports" element={<ReportsPage />} />
                <Route
                  path="/sources"
                  element={
                    <RequirePermission permission="manageSources">
                      <DataSourcesPage />
                    </RequirePermission>
                  }
                />
                <Route
                  path="/icx"
                  element={
                    <RequirePermission permission="manageIcx">
                      <IcxAutomationPage />
                    </RequirePermission>
                  }
                />
                <Route
                  path="/users"
                  element={
                    <RequirePermission permission="manageUsers">
                      <UsersPage />
                    </RequirePermission>
                  }
                />
                <Route
                  path="/settings"
                  element={
                    <RequirePermission permission="manageSettings">
                      <SettingsPage />
                    </RequirePermission>
                  }
                />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </AppShell>
          </TeamScope>
        </SettingsKeyedFilters>
      </DataProvider>
    </SettingsProvider>
  )
}

export function App() {
  return (
    <PreferencesProvider>
      <SessionProvider>
        <Router>
          <Routes>
            <Route path="/invite/:token" element={<InvitePage />} />
            <Route path="*" element={<Gate />} />
          </Routes>
        </Router>
      </SessionProvider>
    </PreferencesProvider>
  )
}
