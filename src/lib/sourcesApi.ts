import { IDLE_HEADER } from '../../shared/auth'
import { idleSeconds } from './activity'
/**
 * Client for /api/sources.
 *
 * When the app runs without its Worker (the static design preview), it falls
 * back to a browser-only store so the page can still be tried out. That mode
 * is always labelled in the UI, and connection tests are not simulated —
 * they report that they need the server.
 */
import { parseSpreadsheetId, validateSourceInput, type ConnectionTestResult, type DataSource, type DataSourceInput, type ValidationErrors } from '../../shared/sources'

export type ApiMode = 'server' | 'browser'

export class ApiError extends Error {
  readonly status: number
  readonly fieldErrors?: ValidationErrors
  constructor(message: string, status: number, fieldErrors?: ValidationErrors) {
    super(message)
    this.status = status
    this.fieldErrors = fieldErrors
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { 'Content-Type': 'application/json', [IDLE_HEADER]: String(idleSeconds()), ...(init?.headers ?? {}) } })
  if (res.status === 401) window.dispatchEvent(new CustomEvent('hv:signed-out'))
  let body: unknown = null
  try {
    body = await res.json()
  } catch {
    /* non-JSON */
  }
  if (!res.ok) {
    const b = body as { message?: string; errors?: ValidationErrors } | null
    throw new ApiError(b?.message ?? (b?.errors ? 'Please fix the highlighted fields.' : `Request failed (HTTP ${res.status})`), res.status, b?.errors)
  }
  return body as T
}

export async function detectMode(): Promise<ApiMode> {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' })
    if (!res.ok) return 'browser'
    const json = (await res.json()) as { ok?: boolean }
    return json.ok ? 'server' : 'browser'
  } catch {
    return 'browser'
  }
}

// ---------------------------------------------------------------- browser-only store (preview)

const KEY = 'csdash.preview.sources.v1'

function load(): DataSource[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as DataSource[]
  } catch {
    return []
  }
}
function save(list: DataSource[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch {
    /* storage unavailable — keep in memory for this visit */
  }
  memory = list
}
let memory: DataSource[] | null = null
const all = () => memory ?? (memory = load())

function localUpsert(input: Partial<DataSourceInput>, id?: string): DataSource {
  const v = validateSourceInput(input)
  if (!v.ok) throw new ApiError('Please fix the highlighted fields.', 400, v.errors)
  const list = all()
  const dup = list.find((s) => s.id !== id && s.spreadsheetId === v.value.spreadsheetId && s.kind === v.value.kind && s.year === v.value.year)
  if (dup) throw new ApiError('This spreadsheet is already registered as the same report type for that year.', 409)
  const now = new Date().toISOString()
  const prev = id ? list.find((s) => s.id === id) : undefined
  if (id && !prev) throw new ApiError('Not found', 404)
  const changed = !prev || prev.spreadsheetId !== v.value.spreadsheetId || prev.kind !== v.value.kind || prev.year !== v.value.year
  const src: DataSource = {
    id: id ?? crypto.randomUUID(),
    name: v.value.name,
    kind: v.value.kind,
    team: v.value.team ?? 'all',
    spreadsheetId: v.value.spreadsheetId,
    year: v.value.year,
    description: v.value.description ?? '',
    enabled: v.value.enabled ?? true,
    status: changed ? 'not_tested' : prev!.status,
    spreadsheetTitle: changed ? null : prev!.spreadsheetTitle,
    lastTestedAt: prev?.lastTestedAt ?? null,
    lastMessage: changed ? null : prev!.lastMessage,
    lastSyncAt: prev?.lastSyncAt ?? null,
    createdAt: prev?.createdAt ?? now,
    updatedAt: now,
  }
  save(id ? list.map((s) => (s.id === id ? src : s)) : [...list, src])
  return src
}

// ---------------------------------------------------------------- public API

export interface SetupInfo {
  serviceAccountConfigured: boolean
  serviceAccountEmail: string | null
}

export function sourcesClient(mode: ApiMode) {
  if (mode === 'server') {
    return {
      setup: () => call<SetupInfo>('/api/sources/setup'),
      list: async () => (await call<{ sources: DataSource[] }>('/api/sources')).sources,
      create: async (input: Partial<DataSourceInput>) => (await call<{ source: DataSource }>('/api/sources', { method: 'POST', body: JSON.stringify(input) })).source,
      update: async (id: string, input: Partial<DataSourceInput>) => (await call<{ source: DataSource }>(`/api/sources/${id}`, { method: 'PUT', body: JSON.stringify(input) })).source,
      setEnabled: async (id: string, enabled: boolean) => (await call<{ source: DataSource }>(`/api/sources/${id}/enabled`, { method: 'PATCH', body: JSON.stringify({ enabled }) })).source,
      remove: async (id: string) => {
        await call(`/api/sources/${id}`, { method: 'DELETE' })
      },
      test: (id: string) => call<{ result: ConnectionTestResult; source: DataSource }>(`/api/sources/${id}/test`, { method: 'POST' }),
    }
  }
  return {
    setup: async (): Promise<SetupInfo> => ({ serviceAccountConfigured: false, serviceAccountEmail: null }),
    list: async () => [...all()],
    create: async (input: Partial<DataSourceInput>) => localUpsert(input),
    update: async (id: string, input: Partial<DataSourceInput>) => localUpsert(input, id),
    setEnabled: async (id: string, enabled: boolean) => {
      const list = all().map((s) => (s.id === id ? { ...s, enabled, updatedAt: new Date().toISOString() } : s))
      save(list)
      return list.find((s) => s.id === id)!
    },
    remove: async (id: string) => save(all().filter((s) => s.id !== id)),
    test: async (id: string) => {
      const src = all().find((s) => s.id === id)
      if (!src) throw new ApiError('Not found', 404)
      const result: ConnectionTestResult = { ok: false, status: 'not_tested', message: 'Connection tests run on the server. This preview has no server, so nothing was contacted.' }
      return { result, source: src }
    },
  }
}

export { parseSpreadsheetId }
