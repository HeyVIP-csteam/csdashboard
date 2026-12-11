/**
 * Cloudflare Worker entry point.
 *
 * Phase 2: only health/meta endpoints exist and the UI runs on demo data.
 * Later phases add, in this order: Google Sheets sync (3–4), analytics API (5),
 * report snapshots (6), and authentication + role checks on every route (7).
 * Until Phase 7 is done and tested, this app must not be deployed publicly.
 */
import { Hono } from 'hono'

export interface Env {
  REPORTING_TZ: string
  APP_ENV: string
}

const app = new Hono<{ Bindings: Env }>()

app.use('/api/*', async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('Referrer-Policy', 'no-referrer')
})

app.get('/api/health', (c) =>
  c.json({ ok: true, env: c.env.APP_ENV, reportingTz: c.env.REPORTING_TZ, time: new Date().toISOString() }),
)

/** Tells the UI where its data comes from. Until Phase 3 there is no real source. */
app.get('/api/meta', (c) =>
  c.json({
    dataMode: 'demo',
    freshness: { status: 'demo', lastSuccessfulSync: null, lastAttempt: null, lastError: null },
  }),
)

app.notFound((c) => c.json({ error: 'not_found' }, 404))
app.onError((err, c) => {
  console.error('Unhandled API error', err)
  return c.json({ error: 'internal_error' }, 500)
})

export default app
