/**
 * API entry point (Hono). Served on Cloudflare Pages through functions/api/[[path]].ts.
 *
 * Phase 3 (in progress): Data Source Management API backed by D1.
 * Later phases add sync (4), analytics API (5), report snapshots (6) and real
 * sign-in (7). Protected routes fail closed in production until Phase 7.
 */
import { Hono } from 'hono'
import type { AppEnv } from './env'
import { sources } from './sources'
import { ensureSchema } from './schema'

const app = new Hono<AppEnv>()

app.use('/api/*', async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('Referrer-Policy', 'no-referrer')
})

app.get('/api/health', (c) =>
  c.json({ ok: true, env: c.env.APP_ENV, reportingTz: c.env.REPORTING_TZ, time: new Date().toISOString() }),
)

/** Tells the UI where its data comes from. Until Phase 5 dashboards use demo data. */
app.get('/api/meta', (c) =>
  c.json({
    dataMode: 'demo',
    freshness: { status: 'demo', lastSuccessfulSync: null, lastAttempt: null, lastError: null },
  }),
)

app.use('/api/sources/*', async (c, next) => {
  await ensureSchema(c.env.DB)
  await next()
})
app.use('/api/sources', async (c, next) => {
  await ensureSchema(c.env.DB)
  await next()
})
app.route('/api/sources', sources)

app.notFound((c) => c.json({ error: 'not_found' }, 404))
app.onError((err, c) => {
  console.error('Unhandled API error', err)
  return c.json({ error: 'internal_error', message: 'Something went wrong on the server.' }, 500)
})

export default app
