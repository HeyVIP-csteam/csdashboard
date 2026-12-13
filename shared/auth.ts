/** Shapes and validation shared by the sign-in API and the UI. */
import type { Role } from './types'

export type UserStatus = 'active' | 'invited' | 'disabled'

export interface PublicUser {
  id: string
  email: string
  name: string
  role: Role
  status: UserStatus
  createdAt: string
  lastLoginAt: string | null
  /** The primary Owner (created at setup): nobody can change their role, disable or remove them. */
  primary: boolean
}

export interface AuthState {
  /** True only while no user exists yet — the first Owner must be created. */
  setupRequired: boolean
  user: PublicUser | null
  /** Minutes without activity before the user is signed out (Settings). */
  idleMinutes?: number
}

/**
 * Sent by the dashboard with every API call: seconds since the person last used the mouse,
 * keyboard or touch screen. Background refreshes therefore don't keep an idle session alive.
 */
export const IDLE_HEADER = 'x-hv-idle'

export const PASSWORD_MIN = 10
export const INVITE_DAYS = 7
export const SESSION_DAYS = 7

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase()
}

export function validateEmail(email: string): string | null {
  const e = normaliseEmail(email)
  if (!e) return 'Enter an email address'
  if (e.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return 'Enter a valid email address'
  return null
}

export function validatePassword(password: string): string | null {
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters`
  if (password.length > 200) return 'Use at most 200 characters'
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return 'Use letters and numbers'
  return null
}

export function validateName(name: string): string | null {
  const n = name.trim()
  if (!n) return 'Enter a name'
  if (n.length > 80) return 'Keep the name under 80 characters'
  return null
}

export function isRole(v: unknown): v is Role {
  return v === 'owner' || v === 'admin'
}
