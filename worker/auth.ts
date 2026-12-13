/**
 * Sign-in: sessions, permission checks and the /api/auth routes.
 *
 * - Passwords: PBKDF2-SHA256 (worker/crypto.ts). Never stored or logged in clear.
 * - Sessions: random token in an HttpOnly, Secure, SameSite=Lax cookie; only
 *   its SHA-256 is stored in D1, so a database leak does not reveal sessions.
 * - First Owner: created once through /api/auth/setup, which requires the
 *   SETUP_CODE secret and only works while no user exists.
 * - Every protected API route declares a permission (shared/permissions.ts)
 *   and is checked here on the server.
 */
import { Hono, type Context, type MiddlewareHandler } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { IDLE_HEADER, INVITE_DAYS, SESSION_DAYS, normaliseEmail, validateEmail, validateName, validatePassword, type AuthState, type PublicUser, type UserStatus } from '../shared/auth'
import { can, type Permission } from '../shared/permissions'
import type { Role } from '../shared/types'
import { hashPassword, randomToken, safeEqual, sha256, verifyPassword } from './crypto'
import { withDefaults } from '../shared/settings'
import type { AppEnv, Env } from './env'

const COOKIE = 'hv_session'
const DAY_MS = 86_400_000
const MAX_FAILURES = 8
const LOCK_MINUTES = 15

export interface UserRow {
  id: string
  email: string
  name: string
  role: Role
  password_hash: string | null
  status: UserStatus
  created_at: string
  updated_at: string
  last_login_at: string | null
  primary_owner?: number
}

export const toPublicUser = (r: UserRow): PublicUser => ({
  id: r.id,
  email: r.email,
  name: r.name,
  role: r.role,
  status: r.status,
  createdAt: r.created_at,
  lastLoginAt: r.last_login_at,
  primary: r.primary_owner === 1,
})

const nowIso = () => new Date().toISOString()

async function readJson<T>(c: Context): Promise<Partial<T>> {
  try {
    const body = await c.req.json()
    return body && typeof body === 'object' ? (body as Partial<T>) : {}
  } catch {
    return {}
  }
}

export async function countUsers(db: D1Database): Promise<number> {
  const r = await db.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>()
  return r?.n ?? 0
}

/** Idle sign-out minutes from Settings, cached briefly per isolate (read on every request). */
let idleCache: { minutes: number; at: number } | null = null
async function idleMinutes(env: Env): Promise<number> {
  if (idleCache && Date.now() - idleCache.at < 60_000) return idleCache.minutes
  const r = await env.DB.prepare("SELECT value FROM settings WHERE key = 'app'").first<{ value: string }>()
  let stored: unknown = null
  try {
    stored = r ? JSON.parse(r.value) : null
  } catch {
    /* defaults */
  }
  const minutes = withDefaults(stored).idleSignOutMinutes
  idleCache = { minutes, at: Date.now() }
  return minutes
}
export function forgetIdleSetting(): void {
  idleCache = null
}

/**
 * Resolves the signed-in, active user from the session cookie.
 * A session ends 7 days after sign-in, or earlier when the person has not used the dashboard
 * (mouse, keyboard, touch) for the idle time set in Settings. The browser reports the idle
 * seconds in a header; background refreshes therefore don't count as activity.
 */
export async function currentUser(c: Context<AppEnv>): Promise<UserRow | null> {
  const token = getCookie(c, COOKIE)
  if (!token) return null
  const hash = await sha256(token)
  const row = await c.env.DB.prepare(
    `SELECT u.*, s.last_active_at AS s_last_active, s.created_at AS s_created FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.status = 'active'`,
  )
    .bind(hash, nowIso())
    .first<UserRow & { s_last_active: string | null; s_created: string }>()
  if (!row) return null

  const now = Date.now()
  const idleSec = Number(c.req.header(IDLE_HEADER))
  const activeAt = Number.isFinite(idleSec) && idleSec >= 0 ? now - Math.min(idleSec, 365 * 86_400) * 1000 : now
  const stored = Date.parse(row.s_last_active ?? row.s_created)
  const lastActive = Math.max(stored, activeAt)
  if (now - lastActive > (await idleMinutes(c.env)) * 60_000) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(hash).run()
    deleteCookie(c, COOKIE, { path: '/', secure: true })
    return null
  }
  if (lastActive - stored > 60_000) await c.env.DB.prepare('UPDATE sessions SET last_active_at = ? WHERE token_hash = ?').bind(new Date(lastActive).toISOString(), hash).run()
  const { s_last_active: _a, s_created: _b, ...user } = row
  void _a
  void _b
  return user as UserRow
}

export async function startSession(c: Context<AppEnv>, userId: string): Promise<void> {
  const token = randomToken()
  const now = Date.now()
  await c.env.DB.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_active_at) VALUES (?, ?, ?, ?, ?)')
    .bind(await sha256(token), userId, new Date(now).toISOString(), new Date(now + SESSION_DAYS * DAY_MS).toISOString(), new Date(now).toISOString())
    .run()
  await c.env.DB.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').bind(new Date(now).toISOString(), userId).run()
  setCookie(c, COOKIE, token, { httpOnly: true, secure: true, sameSite: 'Lax', path: '/', maxAge: SESSION_DAYS * 86_400 })
}

/** Creates a one-time setup link for a user (invite or password reset). Returns the raw token. */
export async function createInvite(db: D1Database, userId: string): Promise<string> {
  const token = randomToken()
  const now = Date.now()
  await db.prepare('UPDATE invites SET used_at = ? WHERE user_id = ? AND used_at IS NULL').bind(new Date(now).toISOString(), userId).run() // older links stop working
  await db
    .prepare('INSERT INTO invites (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256(token), userId, new Date(now).toISOString(), new Date(now + INVITE_DAYS * DAY_MS).toISOString())
    .run()
  return token
}

/** Every protected route uses this. Unknown or unauthorised callers are refused. */
export function requirePermission(permission: Permission): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const user = await currentUser(c)
    if (!user) return c.json({ error: 'unauthorized', message: 'Please sign in.' }, 401)
    if (!can(user.role, permission)) return c.json({ error: 'forbidden', message: 'Your role does not allow this action.' }, 403)
    c.set('role', user.role)
    c.set('userId', user.id)
    await next()
  }
}

async function tooManyAttempts(db: D1Database, email: string): Promise<boolean> {
  const r = await db.prepare('SELECT failures, window_start FROM login_attempts WHERE email = ?').bind(email).first<{ failures: number; window_start: string }>()
  if (!r) return false
  const fresh = Date.now() - Date.parse(r.window_start) < LOCK_MINUTES * 60_000
  return fresh && r.failures >= MAX_FAILURES
}

async function recordFailure(db: D1Database, email: string): Promise<void> {
  const r = await db.prepare('SELECT failures, window_start FROM login_attempts WHERE email = ?').bind(email).first<{ failures: number; window_start: string }>()
  const fresh = r && Date.now() - Date.parse(r.window_start) < LOCK_MINUTES * 60_000
  if (fresh) await db.prepare('UPDATE login_attempts SET failures = failures + 1 WHERE email = ?').bind(email).run()
  else await db.prepare('INSERT OR REPLACE INTO login_attempts (email, failures, window_start) VALUES (?, 1, ?)').bind(email, nowIso()).run()
}

export const auth = new Hono<AppEnv>()

auth.get('/state', async (c) => {
  const user = await currentUser(c)
  const state: AuthState = { setupRequired: (await countUsers(c.env.DB)) === 0, user: user ? toPublicUser(user) : null, idleMinutes: user ? await idleMinutes(c.env) : undefined }
  return c.json(state)
})

/** Names (only names, never emails) of the active Owners, for the sign-in page's "Forgot password?" note. */
auth.get('/owners', async (c) => {
  const { results } = await c.env.DB.prepare("SELECT name FROM users WHERE role = 'owner' AND status = 'active' ORDER BY primary_owner DESC, name").all<{ name: string }>()
  return c.json({ owners: results.map((r) => r.name) })
})

/** Creates the first Owner. Works only while there are no users and with the SETUP_CODE secret. */
auth.post('/setup', async (c) => {
  const body = await readJson<{ code: string; email: string; name: string; password: string }>(c)
  if ((await countUsers(c.env.DB)) > 0) return c.json({ error: 'setup_done', message: 'Setup has already been completed. Please sign in.' }, 409)
  if (!c.env.SETUP_CODE) return c.json({ error: 'setup_unavailable', message: 'Setup code is not configured on the server (SETUP_CODE secret).' }, 503)
  if (typeof body.code !== 'string' || !safeEqual(body.code.trim(), c.env.SETUP_CODE)) return c.json({ error: 'invalid', errors: { code: 'Setup code is not correct' } }, 400)
  const errors: Record<string, string> = {}
  const e1 = validateEmail(body.email ?? '')
  const e2 = validateName(body.name ?? '')
  const e3 = validatePassword(body.password ?? '')
  if (e1) errors.email = e1
  if (e2) errors.name = e2
  if (e3) errors.password = e3
  if (Object.keys(errors).length) return c.json({ error: 'invalid', errors }, 400)
  const id = crypto.randomUUID()
  const now = nowIso()
  try {
    await c.env.DB.prepare(`INSERT INTO users (id, email, name, role, password_hash, status, primary_owner, created_at, updated_at) VALUES (?, ?, ?, 'owner', ?, 'active', 1, ?, ?)`)
      .bind(id, normaliseEmail(body.email!), body.name!.trim(), await hashPassword(body.password!), now, now)
      .run()
  } catch {
    return c.json({ error: 'setup_done', message: 'Setup has already been completed. Please sign in.' }, 409)
  }
  // A concurrent setup could have inserted another user; keep only the first.
  if ((await countUsers(c.env.DB)) > 1) {
    await c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(id).run()
    return c.json({ error: 'setup_done', message: 'Setup has already been completed. Please sign in.' }, 409)
  }
  await startSession(c, id)
  return c.json({ ok: true })
})

auth.post('/login', async (c) => {
  const body = await readJson<{ email: string; password: string }>(c)
  const email = normaliseEmail(body.email ?? '')
  const generic = { error: 'invalid_login', message: 'Email or password is not correct.' }
  if (!email || !body.password) return c.json(generic, 400)
  if (await tooManyAttempts(c.env.DB, email)) return c.json({ error: 'locked', message: `Too many attempts. Try again in ${LOCK_MINUTES} minutes.` }, 429)
  const user = await c.env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first<UserRow>()
  const ok = user ? await verifyPassword(body.password, user.password_hash) : await verifyPassword(body.password, 'pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA==$x') // same work either way
  if (!user || !ok) {
    await recordFailure(c.env.DB, email)
    return c.json(generic, 401)
  }
  if (user.status === 'disabled') return c.json({ error: 'disabled', message: 'This account is disabled. Contact an Owner.' }, 403)
  if (user.status !== 'active') return c.json(generic, 401)
  await c.env.DB.prepare('DELETE FROM login_attempts WHERE email = ?').bind(email).run()
  await startSession(c, user.id)
  return c.json({ ok: true })
})

auth.post('/logout', async (c) => {
  const token = getCookie(c, COOKIE)
  if (token)
    await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?')
      .bind(await sha256(token))
      .run()
  deleteCookie(c, COOKIE, { path: '/', secure: true })
  return c.json({ ok: true })
})

async function findInvite(db: D1Database, token: string): Promise<UserRow | null> {
  const row = await db
    .prepare(`SELECT u.* FROM invites i JOIN users u ON u.id = i.user_id WHERE i.token_hash = ? AND i.used_at IS NULL AND i.expires_at > ? AND u.status != 'disabled'`)
    .bind(await sha256(token), nowIso())
    .first<UserRow>()
  return row ?? null
}

/** Checks a setup link and returns who it is for. */
auth.get('/invite/:token', async (c) => {
  const user = await findInvite(c.env.DB, c.req.param('token'))
  if (!user) return c.json({ error: 'invalid_link', message: 'This link is invalid or has expired. Ask an Owner for a new one.' }, 404)
  return c.json({ email: user.email, name: user.name, isReset: user.status === 'active' })
})

/** Sets the password from a setup link, activates the account and signs in. */
auth.post('/invite/:token', async (c) => {
  const token = c.req.param('token')
  const user = await findInvite(c.env.DB, token)
  if (!user) return c.json({ error: 'invalid_link', message: 'This link is invalid or has expired. Ask an Owner for a new one.' }, 404)
  const body = await readJson<{ password: string }>(c)
  const err = validatePassword(body.password ?? '')
  if (err) return c.json({ error: 'invalid', errors: { password: err } }, 400)
  const now = nowIso()
  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE users SET password_hash = ?, status = 'active', updated_at = ? WHERE id = ?`).bind(await hashPassword(body.password!), now, user.id),
    c.env.DB.prepare('UPDATE invites SET used_at = ? WHERE token_hash = ?').bind(now, await sha256(token)),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id), // sign out other devices after a reset
  ])
  await startSession(c, user.id)
  return c.json({ ok: true })
})
