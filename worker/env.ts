import type { Role } from '../shared/types'

export interface Env {
  DB: D1Database
  REPORTING_TZ: string
  APP_ENV: string
  /** Secret: Google service account JSON key. Never exposed to the browser. */
  GOOGLE_SA_KEY?: string
  /** Secret: one-time code that allows creating the first Owner account. */
  SETUP_CODE?: string
}

export interface AppEnv {
  Bindings: Env
  Variables: { role: Role; userId: string }
}
