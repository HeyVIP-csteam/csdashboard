/**
 * API entry point (Hono). Served on Cloudflare Pages through functions/api/[[path]].ts.
 *
 * Routes:
 *   /api/health                 public
 *   /api/auth/*                 sign-in, first-Owner setup, setup links
 *   /api/users/*                User Management (Owner)
 *   /api/sources/*              Data Sources (Owner, Admin)
 *   /api/data, /api/sync/*      synced dashboard data and Refresh
 *   /api/icx/*                  ICX Automation (Owner); /api/icx/cron for the cron Worker
 * Every protected route checks the signed-in user's role on the server.
 */
import { Hono } from 'hono'
import { csrf } from 'hono/csrf'
import { HTTPException } from 'hono/http-exception'
import { auth } from './auth'
import type { AppEnv } from './env'
import { ensureSchema } from './schema'
import { sources } from './sources'
import { data } from './sync'
import { settings } from './settings'
import { users } from './users'
import { icx } from './icx'

const app = new Hono<AppEnv>()

app.use('/api/*', async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('Referrer-Policy', 'no-referrer')
  c.header('X-Frame-Options', 'DENY')
})

// Reject cross-site form posts; JSON requests from other sites are already blocked by CORS.
app.use('/api/*', csrf())

app.get('/api/health', (c) => c.json({ ok: true, reportingTz: c.env.REPORTING_TZ, time: new Date().toISOString() }))

// Make sure the tables exist before any route that uses the database.
app.use('/api/*', async (c, next) => {
  await ensureSchema(c.env.DB)
  await next()
})

app.route('/api/auth', auth)
app.route('/api/users', users)
app.route('/api/sources', sources)
app.route('/api/settings', settings)
app.route('/api/icx', icx)
app.route('/api', data)

app.notFound((c) => c.json({ error: 'not_found' }, 404))
app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: 'forbidden', message: err.message || 'Request refused.' }, err.status)
  console.error('Unhandled API error', err)
  return c.json({ error: 'internal_error', message: 'Something went wrong on the server.' }, 500)
})

export default app
