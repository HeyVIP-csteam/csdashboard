/**
 * HeyVIP ICX cron Worker.
 *
 * Cloudflare Pages has no scheduled jobs, so this tiny Worker runs every hour
 * and calls the dashboard's /api/icx/cron. The dashboard decides whether the
 * automatic ICX run is due (the hour is set by an Owner in ICX Automation) and
 * continues any run that is not finished yet. One call does one small step, so
 * this Worker calls again until nothing is left (or the hour's budget is used).
 *
 * Settings of this Worker (Cloudflare dashboard → the Worker → Settings):
 *   PAGES_URL   (variable) e.g. https://heyvip-csdashboard.pages.dev
 *   CRON_SECRET (secret)   the same value as CRON_SECRET in the Pages project
 *   Trigger: cron "0 * * * *" (every hour)
 */
const MAX_CALLS = 40 // stays under the free plan's 50 outgoing requests per run

async function run(env) {
  const base = String(env.PAGES_URL || '').replace(/\/+$/, '')
  if (!base || !env.CRON_SECRET) {
    console.error('PAGES_URL or CRON_SECRET is not set')
    return
  }
  for (let i = 0; i < MAX_CALLS; i++) {
    let res
    try {
      res = await fetch(`${base}/api/icx/cron`, { method: 'POST', headers: { 'x-cron-secret': env.CRON_SECRET, 'content-type': 'application/json' }, body: '{}' })
    } catch (e) {
      console.error('Could not reach the dashboard', e)
      return
    }
    if (!res.ok) {
      console.error(`Dashboard answered HTTP ${res.status}`)
      return
    }
    const json = await res.json().catch(() => ({}))
    if (!json.running) return // nothing left to do
  }
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(run(env))
  },
  async fetch() {
    return new Response('HeyVIP ICX cron Worker. It runs on its own every hour; there is nothing to see here.', { headers: { 'content-type': 'text/plain' } })
  },
}
