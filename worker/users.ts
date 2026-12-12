/**
 * /api/users — User Management (Owner only: manageUsers).
 * Owners add people by email and role; the API returns a one-time setup link
 * that the Owner sends to the person. The last active Owner cannot be removed,
 * disabled or demoted, so the system can always be administered.
 *
 * The primary Owner (the account created at setup) is protected: no one, not
 * even another Owner or themselves, can change their role, disable or remove
 * them. Any Owner may create a password reset link for them (that is how the
 * primary Owner gets back in after forgetting the password).
 * Nobody can change their own role.
 */
import { Hono } from 'hono'
import { isRole, normaliseEmail, validateEmail, validateName } from '../shared/auth'
import { createInvite, requirePermission, toPublicUser, type UserRow } from './auth'
import type { AppEnv } from './env'

export const users = new Hono<AppEnv>()
users.use('*', requirePermission('manageUsers'))

const nowIso = () => new Date().toISOString()

async function activeOwners(db: D1Database): Promise<number> {
  const r = await db.prepare(`SELECT COUNT(*) AS n FROM users WHERE role = 'owner' AND status = 'active'`).first<{ n: number }>()
  return r?.n ?? 0
}

const LAST_OWNER = { error: 'last_owner', message: 'There must always be at least one active Owner.' }
const PRIMARY = { error: 'primary_owner', message: 'The primary Owner cannot be changed, disabled or removed.' }

users.get('/', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT * FROM users ORDER BY primary_owner DESC, role DESC, name').all<UserRow>()
  return c.json({ users: results.map(toPublicUser), me: c.get('userId') })
})

users.post('/', async (c) => {
  let body: { email?: string; name?: string; role?: unknown } = {}
  try {
    body = await c.req.json()
  } catch {
    /* empty */
  }
  const errors: Record<string, string> = {}
  const e1 = validateEmail(body.email ?? '')
  const e2 = validateName(body.name ?? '')
  if (e1) errors.email = e1
  if (e2) errors.name = e2
  if (!isRole(body.role)) errors.role = 'Choose a role'
  if (Object.keys(errors).length) return c.json({ error: 'invalid', errors }, 400)
  const email = normaliseEmail(body.email!)
  if (await c.env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first()) return c.json({ error: 'invalid', errors: { email: 'A user with this email already exists' } }, 409)
  const id = crypto.randomUUID()
  const now = nowIso()
  await c.env.DB.prepare(`INSERT INTO users (id, email, name, role, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'invited', ?, ?)`).bind(id, email, body.name!.trim(), body.role, now, now).run()
  const token = await createInvite(c.env.DB, id)
  const user = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRow>()
  return c.json({ user: toPublicUser(user!), linkPath: `/invite/${token}` }, 201)
})

/** Change role and/or enable/disable. */
users.patch('/:id', async (c) => {
  const id = c.req.param('id')
  const target = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRow>()
  if (!target) return c.json({ error: 'not_found' }, 404)
  let body: { role?: unknown; disabled?: unknown } = {}
  try {
    body = await c.req.json()
  } catch {
    /* empty */
  }
  if (target.primary_owner === 1) return c.json(PRIMARY, 403)
  const role = body.role === undefined ? target.role : body.role
  if (!isRole(role)) return c.json({ error: 'invalid', message: 'Invalid role' }, 400)
  if (target.id === c.get('userId') && role !== target.role) return c.json({ error: 'own_role', message: 'You cannot change your own role.' }, 403)
  if (target.id === c.get('userId') && body.disabled === true) return c.json({ error: 'own_account', message: 'You cannot disable your own account.' }, 403)
  let status = target.status
  if (body.disabled === true) status = 'disabled'
  else if (body.disabled === false && target.status === 'disabled') status = target.password_hash ? 'active' : 'invited'

  const losesOwner = target.role === 'owner' && target.status === 'active' && (role !== 'owner' || status !== 'active')
  if (losesOwner && (await activeOwners(c.env.DB)) <= 1) return c.json(LAST_OWNER, 409)

  await c.env.DB.prepare('UPDATE users SET role = ?, status = ?, updated_at = ? WHERE id = ?').bind(role, status, nowIso(), id).run()
  if (status === 'disabled') await c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id).run() // sign them out everywhere
  const row = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRow>()
  return c.json({ user: toPublicUser(row!) })
})

/**
 * Edit name and email (typo fixes). The primary Owner's details can only be changed by the primary Owner.
 * A new email signs the person out and clears their password: they set a new one with the reset link
 * returned here (the UI asks for confirmation first, and the API requires confirmEmailChange: true).
 */
users.put('/:id/profile', async (c) => {
  const id = c.req.param('id')
  const target = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRow>()
  if (!target) return c.json({ error: 'not_found' }, 404)
  if (target.primary_owner === 1 && target.id !== c.get('userId')) return c.json({ error: 'primary_owner', message: "Only the primary Owner can change their own name and email." }, 403)
  let body: { email?: string; name?: string; confirmEmailChange?: boolean } = {}
  try {
    body = await c.req.json()
  } catch {
    /* empty */
  }
  const errors: Record<string, string> = {}
  const e1 = validateEmail(body.email ?? '')
  const e2 = validateName(body.name ?? '')
  if (e1) errors.email = e1
  if (e2) errors.name = e2
  if (Object.keys(errors).length) return c.json({ error: 'invalid', errors }, 400)
  const email = normaliseEmail(body.email!)
  const clash = await c.env.DB.prepare('SELECT id FROM users WHERE email = ? AND id != ?').bind(email, id).first()
  if (clash) return c.json({ error: 'invalid', errors: { email: 'A user with this email already exists' } }, 409)
  const emailChanged = email !== target.email
  if (emailChanged && body.confirmEmailChange !== true) return c.json({ error: 'confirm_required', message: 'Changing the email resets the password. Confirm to continue.' }, 409)

  if (!emailChanged) {
    await c.env.DB.prepare('UPDATE users SET name = ?, updated_at = ? WHERE id = ?').bind(body.name!.trim(), nowIso(), id).run()
    const row = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRow>()
    return c.json({ user: toPublicUser(row!) })
  }

  // The only active Owner would be locked out until they open the link: keep at least one other Owner able to help.
  if (target.role === 'owner' && target.status === 'active' && (await activeOwners(c.env.DB)) <= 1)
    return c.json({ error: 'last_owner', message: 'Add another active Owner before changing this email, so someone can send a new reset link if needed.' }, 409)

  // New email: sign out everywhere, clear the password, and issue a fresh reset link.
  const status = target.status === 'disabled' ? 'disabled' : 'invited'
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET name = ?, email = ?, password_hash = NULL, status = ?, updated_at = ? WHERE id = ?').bind(body.name!.trim(), email, status, nowIso(), id),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM invites WHERE user_id = ?').bind(id),
  ])
  const token = status === 'disabled' ? null : await createInvite(c.env.DB, id)
  const row = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRow>()
  return c.json({ user: toPublicUser(row!), linkPath: token ? `/invite/${token}` : null })
})

/** New one-time setup link (first invite again, or a password reset). */
users.post('/:id/link', async (c) => {
  const target = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(c.req.param('id')).first<UserRow>()
  if (!target) return c.json({ error: 'not_found' }, 404)
  if (target.status === 'disabled') return c.json({ error: 'disabled', message: 'Enable the account before sending a link.' }, 409)
  const token = await createInvite(c.env.DB, target.id)
  return c.json({ linkPath: `/invite/${token}` })
})

users.delete('/:id', async (c) => {
  const id = c.req.param('id')
  const target = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRow>()
  if (!target) return c.json({ error: 'not_found' }, 404)
  if (target.primary_owner === 1) return c.json(PRIMARY, 403)
  if (target.id === c.get('userId')) return c.json({ error: 'own_account', message: 'You cannot remove your own account.' }, 403)
  if (target.role === 'owner' && target.status === 'active' && (await activeOwners(c.env.DB)) <= 1) return c.json(LAST_OWNER, 409)
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM invites WHERE user_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(id),
  ])
  return c.json({ ok: true })
})
