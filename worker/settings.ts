/**
 * /api/settings — workspace settings. Everyone signed in can read them (the
 * pages need the targets); only an Owner can change them.
 */
import { Hono } from 'hono'
import { validateSettings, withDefaults, type AppSettings } from '../shared/settings'
import { forgetIdleSetting, requirePermission } from './auth'
import type { AppEnv, Env } from './env'

export async function loadSettings(env: Env): Promise<AppSettings> {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'app'").first<{ value: string }>()
  try {
    return withDefaults(row ? JSON.parse(row.value) : null)
  } catch {
    return withDefaults(null)
  }
}

export const settings = new Hono<AppEnv>()

settings.get('/', requirePermission('viewDashboard'), async (c) => c.json({ settings: await loadSettings(c.env) }))

settings.put('/', requirePermission('manageSettings'), async (c) => {
  let body: unknown = null
  try {
    body = await c.req.json()
  } catch {
    /* handled by validation */
  }
  const v = validateSettings(body)
  if (!v.ok) return c.json({ error: 'invalid', errors: v.errors }, 400)
  await c.env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('app', ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
  )
    .bind(JSON.stringify(v.value), new Date().toISOString(), c.get('userId') ?? null)
    .run()
  forgetIdleSetting()
  return c.json({ settings: v.value })
})
