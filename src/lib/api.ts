/** Minimal JSON client for the dashboard API. Cookies carry the session. */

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
  const res = await fetch(path, { credentials: 'same-origin', ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } })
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

export const post = <T,>(path: string, data?: unknown) => api<T>(path, { method: 'POST', body: data === undefined ? undefined : JSON.stringify(data) })
