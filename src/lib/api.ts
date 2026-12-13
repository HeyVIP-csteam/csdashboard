/** Minimal JSON client for the dashboard API. Cookies carry the session. */
import { IDLE_HEADER } from '../../shared/auth'
import { idleSeconds } from './activity'

export class ApiError extends Error {
  readonly status: number
  readonly fieldErrors?: Record<string, string>
  constructor(message: string, status: number, fieldErrors?: Record<string, string>) {
    super(message)
    this.status = status
    this.fieldErrors = fieldErrors
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: 'same-origin', ...init, headers: { 'Content-Type': 'application/json', [IDLE_HEADER]: String(idleSeconds()), ...(init?.headers ?? {}) } })
  // Signed out on the server (idle time passed, removed or disabled): tell the session to show the sign-in page.
  if (res.status === 401 && !path.startsWith('/api/auth/')) window.dispatchEvent(new CustomEvent('hv:signed-out'))
  let body: unknown = null
  try {
    body = await res.json()
  } catch {
    /* non-JSON response */
  }
  if (!res.ok) {
    const b = body as { message?: string; errors?: Record<string, string> } | null
    throw new ApiError(b?.message ?? (b?.errors ? 'Please fix the highlighted fields.' : `Request failed (HTTP ${res.status})`), res.status, b?.errors)
  }
  return body as T
}

export const post = <T>(path: string, data?: unknown) => api<T>(path, { method: 'POST', body: data === undefined ? undefined : JSON.stringify(data) })
