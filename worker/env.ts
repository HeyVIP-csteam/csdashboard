import type { Role } from '../shared/types'

export interface Env {
  DB: D1Database
  REPORTING_TZ: string
  APP_ENV: string
  /** Secret: Google service account JSON key (Phase 3). Never exposed to the browser. */
  GOOGLE_SA_KEY?: string
}

export interface AppEnv {
  Bindings: Env
  Variables: { role: Role }
}
