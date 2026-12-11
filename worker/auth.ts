/**
 * Permission middleware. Every API route declares the permission it needs.
 *
 * Phase 2–6: there is no sign-in yet. Outside production, requests are treated
 * as an Owner so the app can be developed and tested locally. In production
 * the check FAILS CLOSED: until Phase 7 adds real sessions, every protected
 * route returns 403, so an accidental early deploy cannot expose admin actions.
 */
import type { MiddlewareHandler } from 'hono'
import { can, type Permission } from '../shared/permissions'
import type { Role } from '../shared/types'
import type { AppEnv } from './env'

export function requirePermission(permission: Permission): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    let role: Role | null = null
    if (c.env.APP_ENV !== 'production') role = 'owner' // development only — replaced by session lookup in Phase 7
    if (!role) return c.json({ error: 'unauthorized', message: 'Sign-in is not available yet.' }, 401)
    if (!can(role, permission)) return c.json({ error: 'forbidden', message: 'Your role does not allow this action.' }, 403)
    c.set('role', role)
    await next()
  }
}
