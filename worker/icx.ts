/**
 * /api/icx — ICX Automation. Owner only (manageIcx), checked on every route.
 * /api/icx/cron is called by the hourly cron Worker with the CRON_SECRET header
 * instead of a session.
 */
import { Hono } from 'hono'
import {
  JOB_LABELS,
  addDays,
  MONTH_ABBR,
  MONTH_FULL,
  daysInMonth,
  isAllowedIcxUrl,
  missingForJob,
  parseYmd,
  taipeiNow,
  validateIcxConfig,
  weekRanges,
  ymd,
  ymdNum,
  type IcxJobKind,
  type IcxSkillTarget,
  type IcxStatus,
} from '../shared/icx'
import { requirePermission } from './auth'
import { safeEqual } from './crypto'
import type { AppEnv, Env } from './env'
import { IcxError, getToken, loginSummary, putSetting, removeLogin, saveLogin, signIn } from './icxClient'
import {
  activeJob,
  cancelJob,
  createJob,
  dayUnits,
  getJob,
  jobHistory,
  loadConfig,
  loadRuntime,
  readyJobs,
  startAutoRunIfDue,
  sheetCoverage,
  stepJob,
  trimHistory,
  weekCheckUnits,
  yearLayout,
  type NewJob,
} from './icxJobs'

const allowLocal = (env: Env) => env.APP_ENV === 'development'

async function status(env: Env): Promise<IcxStatus> {
  const cfg = await loadConfig(env)
  const rt = await loadRuntime(env)
  const { results } = await env.DB.prepare(
    "SELECT s.id, s.name, s.kind, s.team, s.year, json_extract(d.rows_json, '$.layout') AS layout FROM data_sources s LEFT JOIN source_data d ON d.source_id = s.id WHERE s.enabled = 1 AND s.kind IN ('chat_report', 'skill_report') ORDER BY s.kind, s.year DESC, s.team",
  ).all<{
    id: string
    name: string
    kind: 'chat_report' | 'skill_report'
    team: string
    year: number
    layout: 'weekly' | 'daily' | null
  }>()
  return {
    configured: !missingForJob(cfg, 'daily').length || !missingForJob(cfg, 'skill').length,
    login: await loginSummary(env),
    hasKey: !!env.ICX_KEY && env.ICX_KEY.length >= 16,
    hasCron: !!env.CRON_SECRET && env.CRON_SECRET.length >= 16,
    lastCronAt: rt.lastCronAt,
    lastAutoDate: rt.lastAutoDate,
    config: cfg,
    targets: results,
    active: await activeJob(env),
    history: await jobHistory(env, 80),
  }
}

async function body<T>(c: { req: { json: () => Promise<unknown> } }): Promise<Partial<T>> {
  try {
    const b = await c.req.json()
    return b && typeof b === 'object' ? (b as Partial<T>) : {}
  } catch {
    return {}
  }
}

export const icx = new Hono<AppEnv>()

// ── cron (no session; shared secret) ──
icx.post('/cron', async (c) => {
  const secret = c.env.CRON_SECRET
  const given = c.req.header('x-cron-secret') ?? ''
  if (!secret || secret.length < 16 || !safeEqual(given, secret)) return c.json({ error: 'forbidden' }, 403)
  await putSetting(c.env, 'icx_runtime', JSON.stringify({ ...(await loadRuntime(c.env)), lastCronAt: new Date().toISOString() }))
  const started = await startAutoRunIfDue(c.env)
  const job = await activeJob(c.env)
  if (job) await stepJob(c.env, job.id)
  else await trimHistory(c.env)
  // "running" tells the cron Worker whether to call again now; paused weeks wait for a later check.
  return c.json({ started: started.length, running: await readyJobs(c.env) })
})

// Missing Google Sheets warning at the top of the dashboard (Owners and Admins can add sheets).
icx.get('/coverage', requirePermission('manageSources'), async (c) => c.json(await sheetCoverage(c.env)))

icx.use('*', requirePermission('manageIcx'))

icx.get('/', async (c) => c.json(await status(c.env)))

icx.put('/config', async (c) => {
  const v = validateIcxConfig(await body(c), allowLocal(c.env))
  if (!v.ok) return c.json({ error: 'invalid', errors: v.errors }, 400)
  await putSetting(c.env, 'icx', JSON.stringify(v.value), c.get('userId') ?? null)
  return c.json(await status(c.env))
})

icx.put('/login', async (c) => {
  const b = await body<{ email: string; password: string }>(c)
  const email = String(b.email ?? '').trim()
  const password = String(b.password ?? '')
  if (!email || !password) return c.json({ error: 'invalid', message: 'Enter the ICX email and password.' }, 400)
  if (email.length > 200 || password.length > 200) return c.json({ error: 'invalid', message: 'That email or password is too long.' }, 400)
  if (!c.env.ICX_KEY || c.env.ICX_KEY.length < 16) return c.json({ error: 'not_configured', message: 'Add the ICX_KEY secret in Cloudflare first (see docs/DEPLOYMENT.md), then try again.' }, 400)
  const cfg = await loadConfig(c.env)
  if (!cfg.baseUrl || !isAllowedIcxUrl(cfg.baseUrl, allowLocal(c.env))) return c.json({ error: 'not_configured', message: 'Save the ICX API address in Settings below first.' }, 400)
  try {
    await signIn(cfg.baseUrl, email, password) // same as the scripts: only a login that works is saved
  } catch (e) {
    return c.json({ error: 'login_failed', message: `Login failed, nothing saved. ${e instanceof IcxError ? e.message : ''}`.trim() }, 400)
  }
  await saveLogin(c.env, { email, password, savedAt: new Date().toISOString() }, c.get('userId') ?? null)
  return c.json(await status(c.env))
})

icx.delete('/login', async (c) => {
  await removeLogin(c.env)
  return c.json(await status(c.env))
})

icx.post('/login/test', async (c) => {
  try {
    await getToken(c.env, await loadConfig(c.env), true)
    return c.json({ ok: true, message: 'ICX login works.' })
  } catch (e) {
    return c.json({ ok: false, message: e instanceof IcxError ? e.message : 'Could not sign in to ICX.' }, 400)
  }
})

interface RunRequest {
  kind: IcxJobKind
  dryRun: boolean
  /** daily: yesterday | date | month; skill: month */
  mode: 'yesterday' | 'date' | 'month'
  date: string
  month: string // YYYY-MM
  skillTarget: IcxSkillTarget
  force: boolean
  retryOf: string
}

icx.post('/jobs', async (c) => {
  const b = await body<RunRequest>(c)
  if (b.kind !== 'daily' && b.kind !== 'skill') return c.json({ error: 'invalid', message: 'Choose a report.' }, 400)
  const kind = b.kind
  const cfg = await loadConfig(c.env)
  const missing = missingForJob(cfg, kind)
  if (missing.length) return c.json({ error: 'not_configured', message: `Fill in ${missing.join(', ')} in Settings first.` }, 400)
  if (!(await loginSummary(c.env))) return c.json({ error: 'not_configured', message: 'Add the ICX login first.' }, 400)
  const running = await activeJob(c.env)
  if (running) return c.json({ error: 'busy', message: `Another run is in progress (${JOB_LABELS[running.kind]} · ${running.label}). Wait for it or stop it first.`, job: running }, 409)

  const now = taipeiNow()
  const todayNum = ymdNum(now.y, now.m, now.d)
  const dryRun = !!b.dryRun
  const job: NewJob = { kind, trigger: 'manual', dryRun, label: '', createdBy: c.get('userId') ?? null }

  if (b.retryOf) {
    const prev = await getJob(c.env, String(b.retryOf))
    if (!prev || prev.kind !== kind) return c.json({ error: 'invalid', message: 'That run was not found.' }, 400)
    const failed = prev.units.filter((u) => u.state === 'failed' || (u.state === 'warn' && u.failedBrands?.length))
    if (!failed.length) return c.json({ error: 'invalid', message: 'Nothing failed in that run.' }, 400)
    job.label = `Retry — ${prev.label}`
    job.dryRun = prev.dryRun
    if (kind === 'daily') {
      job.dates = failed.map((u) => u.key)
      job.onlyBrands = Object.fromEntries(failed.filter((u) => u.state === 'warn' && u.failedBrands?.length).map((u) => [u.key, u.failedBrands!]))
    } else if (failed.some((u) => /^[dcw]:/.test(u.key))) {
      // Daily Skill report: a failed day is written again; a failed check redoes its whole week.
      const units: NonNullable<NewJob['units']> = []
      const weeks = new Set<string>()
      for (const u of failed) {
        const [k, v] = [u.key.slice(0, 1), u.key.slice(2)]
        if (k === 'd') units.push(...dayUnits([v]))
        else {
          const t =
            k === 'w'
              ? v.split('-').map(Number)
              : (() => {
                  const p = parseYmd(v)!
                  return [p.y, p.m, p.d <= 7 ? 1 : p.d <= 14 ? 2 : p.d <= 21 ? 3 : 4]
                })()
          const wk = t.join('-')
          if (!weeks.has(wk)) {
            weeks.add(wk)
            units.push(...weekCheckUnits(t[0], t[1], t[2], addDays(now, -1)))
          }
        }
      }
      job.units = units
    } else {
      job.weeks = failed.map((u) => {
        const [y, m, w] = u.key.split('-').map(Number)
        return { y, m, w, force: true }
      })
    }
  } else if (kind === 'daily') {
    if (b.mode === 'yesterday') {
      const t = addDays(now, -1)
      job.dates = [ymd(t.y, t.m, t.d)]
      job.label = `Yesterday — ${MONTH_ABBR[t.m - 1]} ${t.d}, ${t.y}`
    } else if (b.mode === 'date') {
      const t = parseYmd(String(b.date ?? ''))
      if (!t) return c.json({ error: 'invalid', message: 'Choose a date.' }, 400)
      // Today is not finished: its numbers would be incomplete and nothing would correct them later.
      if (ymdNum(t.y, t.m, t.d) >= todayNum) return c.json({ error: 'invalid', message: 'Today isn’t finished yet, so its numbers would be incomplete. Choose yesterday or an earlier day.' }, 400)
      job.dates = [ymd(t.y, t.m, t.d)]
      job.label = `${MONTH_ABBR[t.m - 1]} ${t.d}, ${t.y}`
    } else {
      const m = /^(\d{4})-(\d{2})$/.exec(String(b.month ?? ''))
      if (!m || +m[2] < 1 || +m[2] > 12) return c.json({ error: 'invalid', message: 'Choose a month.' }, 400)
      const y = +m[1]
      const mo = +m[2]
      if (ymdNum(y, mo, 1) > todayNum) return c.json({ error: 'invalid', message: `${MONTH_FULL[mo - 1]} has not started yet.` }, 400)
      const last = y === now.y && mo === now.m ? now.d - 1 : daysInMonth(y, mo) // current month → up to yesterday (today isn't finished)
      if (last < 1) return c.json({ error: 'invalid', message: 'No day of this month has finished yet.' }, 400)
      job.dates = Array.from({ length: last }, (_, i) => ymd(y, mo, i + 1))
      job.label = `${MONTH_FULL[mo - 1]} ${y}`
    }
  } else if (b.mode === 'date') {
    // Daily Skill report (2027 layout): one day
    const t = parseYmd(String(b.date ?? ''))
    if (!t) return c.json({ error: 'invalid', message: 'Choose a date.' }, 400)
    if (ymdNum(t.y, t.m, t.d) >= todayNum) return c.json({ error: 'invalid', message: 'Today isn’t finished yet, so its numbers would be incomplete. Choose yesterday or an earlier day.' }, 400)
    if ((await yearLayout(c.env, t.y)) !== 'daily') return c.json({ error: 'invalid', message: `The ${t.y} Skill report is written by week. Choose a month instead.` }, 400)
    job.units = dayUnits([ymd(t.y, t.m, t.d)])
    job.label = `${MONTH_ABBR[t.m - 1]} ${t.d}, ${t.y}`
  } else {
    const m = /^(\d{4})-(\d{2})$/.exec(String(b.month ?? '')) ?? [null, String(now.y), String(now.m).padStart(2, '0')]
    const y = +m[1]!
    const mo = +m[2]!
    if (!(mo >= 1 && mo <= 12) || ymdNum(y, mo, 1) > todayNum) return c.json({ error: 'invalid', message: 'That month has not started yet.' }, 400)
    if ((await yearLayout(c.env, y)) === 'daily') {
      // Daily Skill report: every finished day of the month, checked; each finished week completed.
      const yesterday = addDays(now, -1)
      if (ymdNum(y, mo, 1) > ymdNum(yesterday.y, yesterday.m, yesterday.d)) return c.json({ error: 'invalid', message: 'No day of this month has finished yet.' }, 400)
      job.units = weekRanges(y, mo)
        .filter((w) => ymdNum(y, mo, w.start) <= ymdNum(yesterday.y, yesterday.m, yesterday.d))
        .flatMap((w) => weekCheckUnits(y, mo, w.week, yesterday))
      job.label = `${MONTH_FULL[mo - 1]} ${y} · days + week checks`
    } else {
      const target: IcxSkillTarget = b.skillTarget === 'internal' || b.skillTarget === 'outsource' ? b.skillTarget : 'both'
      job.skillTarget = target
      job.weeks = weekRanges(y, mo).map((w) => ({ y, m: mo, w: w.week, force: !!b.force }))
      job.label = `${MONTH_FULL[mo - 1]} ${y}${target === 'both' ? '' : ` · ${target === 'internal' ? 'Internal' : 'Outsource'} only`}`
    }
  }
  const created = await createJob(c.env, job)
  await trimHistory(c.env)
  return c.json({ job: created })
})

icx.get('/jobs/:id', async (c) => {
  const job = await getJob(c.env, c.req.param('id'), true)
  return job ? c.json({ job }) : c.json({ error: 'not_found' }, 404)
})

icx.post('/jobs/:id/step', async (c) => {
  const job = await stepJob(c.env, c.req.param('id'))
  return job ? c.json({ job }) : c.json({ error: 'not_found' }, 404)
})

icx.post('/jobs/:id/cancel', async (c) => {
  await cancelJob(c.env, c.req.param('id'))
  return c.json(await status(c.env))
})
