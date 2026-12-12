/**
 * ICX API client (server only).
 *
 * Signs in with the ICX login an Owner saved in ICX Automation, keeps the
 * token and refreshes it by itself — the same flow as the Apps Scripts'
 * "Set ICX login (auto token)". The login and tokens are stored encrypted with
 * the ICX_KEY secret (AES-GCM); the password is never sent back to the browser.
 */
import type { IcxConfig, LeaderboardAgent } from '../shared/icx'
import { fromB64, toB64 } from './crypto'
import type { Env } from './env'

export class IcxError extends Error {
  constructor(
    message: string,
    readonly kind: 'config' | 'sheet' | 'auth' | 'forbidden' | 'timeout' | 'busy' | 'http',
    readonly status = 0,
  ) {
    super(message)
  }
}

// ─────────────────────────── encryption ───────────────────────────

async function aesKey(env: Env): Promise<CryptoKey> {
  if (!env.ICX_KEY || env.ICX_KEY.length < 16) throw new IcxError('The ICX_KEY secret is not set up yet (see docs/DEPLOYMENT.md).', 'config')
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`heyvip-icx:${env.ICX_KEY}`))
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

export async function seal(env: Env, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(env), new TextEncoder().encode(JSON.stringify(value)))
  return `v1.${toB64(iv)}.${toB64(ct)}`
}

export async function open<T>(env: Env, sealed: string): Promise<T | null> {
  const [v, iv, ct] = sealed.split('.')
  if (v !== 'v1' || !iv || !ct) return null
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv) }, await aesKey(env), fromB64(ct))
    return JSON.parse(new TextDecoder().decode(pt)) as T
  } catch (e) {
    if (e instanceof IcxError) throw e
    return null // ICX_KEY changed: the login has to be entered again
  }
}

// ─────────────────────────── stored login / token ───────────────────────────

export interface IcxLogin {
  email: string
  password: string
  savedAt: string
}

interface TokenState {
  token: string
  refresh: string
  issuedAt: number
  base: string
  email: string
}

async function getSetting(env: Env, key: string): Promise<string | null> {
  const r = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first<{ value: string }>()
  return r?.value ?? null
}

export async function putSetting(env: Env, key: string, value: string, by: string | null = null): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
  )
    .bind(key, value, new Date().toISOString(), by)
    .run()
}

export async function loadLogin(env: Env): Promise<IcxLogin | null> {
  const raw = await getSetting(env, 'icx_login')
  return raw ? open<IcxLogin>(env, raw) : null
}

/** Email and date only — for the page. Works without decrypting. */
export async function loginSummary(env: Env): Promise<{ email: string; savedAt: string } | null> {
  const raw = await getSetting(env, 'icx_login_info')
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export async function saveLogin(env: Env, login: IcxLogin, by: string | null): Promise<void> {
  await putSetting(env, 'icx_login', await seal(env, login), by)
  await putSetting(env, 'icx_login_info', JSON.stringify({ email: login.email, savedAt: login.savedAt }), by)
  await env.DB.prepare("DELETE FROM settings WHERE key = 'icx_token'").run()
}

export async function removeLogin(env: Env): Promise<void> {
  await env.DB.prepare("DELETE FROM settings WHERE key IN ('icx_login', 'icx_login_info', 'icx_token')").run()
}

function jwtExp(token: string): number | null {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const json = JSON.parse(atob(part + '='.repeat((4 - (part.length % 4)) % 4))) as { exp?: number }
    return typeof json.exp === 'number' ? json.exp : null
  } catch {
    return null
  }
}

const TOKEN_SAFE_AGE_MS = 25 * 60 * 1000 // used when the token has no expiry inside

async function postJson(url: string, body: unknown): Promise<{ data?: { token?: string; access_token?: string; refresh_token?: string } }> {
  let res: Response
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) })
  } catch {
    throw new IcxError('Could not reach ICX. Check the ICX API address.', 'timeout')
  }
  let json: { message?: string; error?: { message?: string } | string; data?: { token?: string; access_token?: string; refresh_token?: string } } | null = null
  try {
    json = await res.json()
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const msg = json?.message ?? (typeof json?.error === 'string' ? json.error : json?.error?.message)
    throw new IcxError(`ICX sign-in failed (HTTP ${res.status}${msg ? ` | ${msg}` : ''}).`, res.status === 401 || res.status === 400 ? 'auth' : 'http', res.status)
  }
  return json ?? {}
}

function tokenFrom(json: { data?: { token?: string; access_token?: string; refresh_token?: string } }): { token: string; refresh: string } {
  const token = String(json.data?.token ?? json.data?.access_token ?? '').trim()
  if (!token) throw new IcxError('ICX did not return a token.', 'auth')
  return { token, refresh: String(json.data?.refresh_token ?? '').trim() }
}

/** Signs in with an email and password (used to check a login before it is saved). */
export async function signIn(base: string, email: string, password: string): Promise<{ token: string; refresh: string }> {
  return tokenFrom(await postJson(`${base}/api/v1/auth/sign-in`, { email, password }))
}

async function storeToken(env: Env, t: TokenState): Promise<void> {
  await putSetting(env, 'icx_token', await seal(env, t))
}

/** A valid ICX token: the saved one, a refreshed one, or a new sign-in. */
export async function getToken(env: Env, cfg: IcxConfig, forceNew = false): Promise<string> {
  const login = await loadLogin(env)
  if (!login) throw new IcxError('No ICX login saved yet. An Owner can add it in ICX Automation.', 'config')
  const raw = await getSetting(env, 'icx_token')
  const saved = raw ? await open<TokenState>(env, raw) : null
  const usable = saved && saved.base === cfg.baseUrl && saved.email === login.email ? saved : null

  if (usable && !forceNew) {
    const exp = jwtExp(usable.token)
    if (exp ? exp * 1000 - Date.now() > 2 * 60 * 1000 : Date.now() - usable.issuedAt < TOKEN_SAFE_AGE_MS) return usable.token
  }
  if (usable?.refresh) {
    try {
      const t = tokenFrom(await postJson(`${cfg.baseUrl}/api/v1/auth/refresh`, { refresh_token: usable.refresh }))
      await storeToken(env, { ...t, refresh: t.refresh || usable.refresh, issuedAt: Date.now(), base: cfg.baseUrl, email: login.email })
      return t.token
    } catch {
      /* refresh failed: sign in again */
    }
  }
  const t = await signIn(cfg.baseUrl, login.email, login.password)
  await storeToken(env, { ...t, issuedAt: Date.now(), base: cfg.baseUrl, email: login.email })
  return t.token
}

/** Runs fn with a token; on 401, gets a fresh token and tries once more. */
export async function withToken<T>(env: Env, cfg: IcxConfig, fn: (token: string) => Promise<T>): Promise<T> {
  try {
    return await fn(await getToken(env, cfg))
  } catch (e) {
    if (!(e instanceof IcxError) || e.kind !== 'auth') throw e
    return fn(await getToken(env, cfg, true))
  }
}

// ─────────────────────────── report requests ───────────────────────────

/** ICX takes ~20–29 s for a day of the leaderboard and gives up at 30 s; allow a little more. */
const REQUEST_TIMEOUT_MS = 45_000

async function icxGet(url: string, token: string): Promise<unknown> {
  let res: Response
  try {
    res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
  } catch {
    throw new IcxError('ICX server timeout', 'timeout')
  }
  if (res.status === 401) throw new IcxError('ICX token invalid or expired (401).', 'auth', 401)
  if (res.status === 403) throw new IcxError('No permission (403). Check the workspace ID / team IDs and the ICX account.', 'forbidden', 403)
  if (res.status === 408 || res.status === 502 || res.status === 503 || res.status === 504) throw new IcxError(`ICX server timeout (${res.status})`, 'timeout', res.status)
  if (res.status === 429) throw new IcxError('ICX is busy (429 too many requests)', 'busy', 429)
  if (!res.ok) throw new IcxError(`ICX API error ${res.status}`, 'http', res.status)
  try {
    return await res.json()
  } catch {
    throw new IcxError('ICX returned an unreadable answer', 'http', res.status)
  }
}

const range = (start: string, end: string) => `local_start_at=${start}+00:00:00&local_end_at=${end}+23:59:59&timezone=8`

/** Agent-handled and bot-only conversations of one bot (brand) for one day. */
export async function fetchOverview(cfg: IcxConfig, token: string, date: string, botId: string): Promise<{ agent: number; bot: number }> {
  const url = `${cfg.baseUrl}/api/v3/reports/workspaces/${encodeURIComponent(cfg.workspaceId)}/conversations/overview?${range(date, date)}&bot_id[]=${encodeURIComponent(botId)}`
  const json = (await icxGet(url, token)) as { data?: { agent_handled_conversations?: unknown; bot_only_conversations?: unknown } }
  const d = json?.data ?? {}
  return { agent: Number(d.agent_handled_conversations) || 0, bot: Number(d.bot_only_conversations) || 0 }
}

export const PAGE_LIMIT = 100

/** One page of the agent performance leaderboard. */
export async function fetchLeaderboardPage(cfg: IcxConfig, token: string, start: string, end: string, offset: number): Promise<{ agents: LeaderboardAgent[]; total: number }> {
  let q = range(start, end)
  for (const t of cfg.teams) q += `&team_id[]=${encodeURIComponent(t.id)}`
  q += `&limit=${PAGE_LIMIT}&offset=${offset}`
  const json = (await icxGet(`${cfg.baseUrl}/api/v3/reports/workspaces/${encodeURIComponent(cfg.workspaceId)}/agents/performance/leaderboard?${q}`, token)) as {
    data?: { agents?: LeaderboardAgent[]; pagination?: { total?: number } }
  }
  return { agents: json?.data?.agents ?? [], total: json?.data?.pagination?.total ?? 0 }
}

/** All pages of a date range. */
export async function fetchLeaderboard(cfg: IcxConfig, token: string, start: string, end: string): Promise<LeaderboardAgent[]> {
  const first = await fetchLeaderboardPage(cfg, token, start, end, 0)
  let all = first.agents
  for (let off = PAGE_LIMIT; off < first.total && first.agents.length; off += PAGE_LIMIT) {
    const page = await fetchLeaderboardPage(cfg, token, start, end, off)
    all = all.concat(page.agents)
    if (!page.agents.length) break
  }
  return all
}

/** Keep only the fields we need (smaller job state). */
export function slim(agents: LeaderboardAgent[]): LeaderboardAgent[] {
  const keep = ['agent_name', 'assigned_chats', 'frt_sec', 'srt_sec', 'ht_sec']
  return agents.map((a) => Object.fromEntries(Object.entries(a).filter(([k]) => keep.includes(k) || /csat|rating|rated|survey|feedback/i.test(k))))
}
