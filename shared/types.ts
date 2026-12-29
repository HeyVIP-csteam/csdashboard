/**
 * Domain model for the INR Customer Service dashboard.
 *
 * These shapes mirror what the real INR Google Sheets actually contain
 * (see docs/DATA_DICTIONARY.md). Nothing here assumes data that the sheets
 * do not have: there is no hourly volume, no resolved/pending status and no
 * bot handover data, so those metrics are deliberately absent.
 */

export const BRANDS = ['CX', 'MP', 'BJ', 'BV', 'Welcome'] as const
export type Brand = (typeof BRANDS)[number]

/** One row per day per brand — from "INR Weekly & monthly chat report", month tabs. */
export interface DailyVolume {
  date: string // YYYY-MM-DD, GMT+8
  brand: Brand
  /** "Chat Assigned to Agent". null = no data recorded (not zero). */
  agent: number | null
  /** "Chat Not assigned to Agent (Only By Bot)". null = no data recorded. */
  bot: number | null
}

export type Team = 'Internal' | 'Outsource'

/** One row per agent per reporting week — from "CX INR Skill report", month tabs. */
export interface AgentWeekly {
  month: string // YYYY-MM
  weekIndex: number // 1..4, as defined by the sheet
  weekStart: string // YYYY-MM-DD
  weekEnd: string // YYYY-MM-DD
  agentId: string // PSD-ID
  agentName: string
  team: Team
  chats: number | null
  frtSec: number | null
  mrtSec: number | null
  ahtSec: number | null
  /** Share of chats that received a customer rating (0..1). */
  csatRate: number | null
}

/** One agent on one day (2027 DAILY SKILL REPORT). Same units as AgentWeekly. */
export interface AgentDaily {
  date: string // YYYY-MM-DD
  agentId: string
  agentName: string
  team: Team
  chats: number
  frtSec: number | null
  mrtSec: number | null
  ahtSec: number | null
  csatRate: number | null
}

export const MISTAKE_TYPES = ['No Reply', 'No Follow SOP', 'Late Reply', 'Wrong Information', 'Angry With Player', 'No solution', 'No explanation', 'Verbal warning', 'Warning letter'] as const
export type MistakeType = (typeof MISTAKE_TYPES)[number]

/** One row per QA finding — from "CX INR Mistake report", month tabs. */
export interface QaMistake {
  id: string
  date: string
  agentName: string
  agentId: string | null
  /** One of MISTAKE_TYPES, or the sheet's own text when it is outside the list. */
  type: MistakeType | (string & {})
  chatRef: string | null
  remark: string | null
  pic: string | null
  team?: Team
}

/**
 * Freshness of the data being shown.
 *  - live:   read straight from Google Sheets during this request (source preview only)
 *  - cached: served from the database, within the configured sync interval
 *  - stale:  last sync failed or is overdue; showing the last successful sync
 *  - none:   no data has been synced yet
 */
export type FreshnessStatus = 'live' | 'cached' | 'stale' | 'none'

export interface Freshness {
  status: FreshnessStatus
  lastSuccessfulSync: string | null // ISO timestamp
  lastAttempt: string | null
  lastError: string | null
}

export interface Dataset {
  daily: DailyVolume[]
  agentWeekly: AgentWeekly[]
  /** Daily rows per agent (2027 DAILY SKILL REPORT only; 2026 sheets are weekly). The weeks are also in agentWeekly. */
  agentDaily?: AgentDaily[]
  mistakes: QaMistake[]
  freshness: Freshness
  /** Problems found in the sheets during the last sync, e.g. "Jul: 15 CSAT values entered as a percentage". */
  warnings?: { source: string; message: string }[]
}

export type Role = 'owner' | 'admin'
