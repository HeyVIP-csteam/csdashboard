/**
 * Data source configuration. A source is one Google Spreadsheet that an Owner
 * or Admin registers in the Data Sources page by pasting its link or ID —
 * nothing about specific spreadsheets is hard-coded.
 *
 * The *kind* tells the sync engine which layout parser to use. Kinds match
 * the three existing INR sheet layouts (see docs/DATA_DICTIONARY.md).
 */

export const MONTH_TABS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

export type SourceKind = 'chat_report' | 'skill_report' | 'mistake_report'

export interface SourceKindDef {
  label: string
  description: string
  /** Tabs the parser needs. Missing required tabs fail the connection test. */
  requiredTabs: readonly string[]
  /** Tabs read when present; absence is reported as a warning. */
  optionalTabs: readonly string[]
  feeds: string
}

export const SOURCE_KINDS: Record<SourceKind, SourceKindDef> = {
  chat_report: {
    label: 'Weekly & monthly chat report',
    description: 'Daily chats per brand, agent-assigned vs bot-only (one tab per month).',
    requiredTabs: MONTH_TABS,
    optionalTabs: [],
    feeds: 'Overview, Daily Report, Peaks & Valleys, Automation',
  },
  skill_report: {
    label: 'Skill report',
    description:
      'Total Chat, FRT, MRT, AHT and CSAT per agent (one tab per month): the weekly Skill report (2026), or the DAILY SKILL REPORT (2027, one row per agent per day — choose All teams; its Team column decides Internal / Outsource).',
    requiredTabs: MONTH_TABS,
    optionalTabs: [],
    feeds: 'Overview, SLA Performance',
  },
  mistake_report: {
    label: 'Mistake report',
    description: 'QA findings log: date, agent, mistake type, chat link, remark (one tab per month).',
    requiredTabs: MONTH_TABS,
    optionalTabs: [],
    feeds: 'QA Mistakes, Overview',
  },
}

export type Team = 'all' | 'internal' | 'outsource'

export const TEAMS: Record<Team, string> = { all: 'All teams', internal: 'Internal', outsource: 'Outsource' }

export const isTeam = (v: unknown): v is Team => v === 'all' || v === 'internal' || v === 'outsource'

export type SourceStatus = 'not_tested' | 'connected' | 'warning' | 'error'

export interface DataSource {
  id: string
  name: string
  kind: SourceKind
  /** Which team the sheet covers. Chat reports are shared ('all'). */
  team: Team
  spreadsheetId: string
  /** Calendar year the spreadsheet covers, e.g. 2026. Month tabs are read as this year. */
  year: number
  description: string
  enabled: boolean
  status: SourceStatus
  /** Title Google reports for the spreadsheet at the last successful test */
  spreadsheetTitle: string | null
  lastTestedAt: string | null
  lastMessage: string | null
  lastSyncAt: string | null
  /** Why the last sync of this sheet failed; null after a good sync. */
  lastSyncError?: string | null
  /** Skill report layout found at the last sync: weekly (2026) or daily (2027 DAILY SKILL REPORT) */
  layout?: 'weekly' | 'daily' | null
  /** Daily layout: agents and days read at the last sync */
  summary?: { agents: number; internal: number; outsource: number; days: number; rows: number } | null
  createdAt: string
  updatedAt: string
}

export interface DataSourceInput {
  name: string
  kind: SourceKind
  team?: Team
  spreadsheet: string // link or bare ID
  year: number
  description?: string
  enabled?: boolean
}

export interface ConnectionTestResult {
  ok: boolean
  status: SourceStatus
  message: string
  spreadsheetTitle?: string
  foundTabs?: string[]
  missingRequired?: string[]
  missingOptional?: string[]
}

/** Accepts a full Google Sheets link or a bare spreadsheet ID. Returns null when neither. */
export function parseSpreadsheetId(input: string): string | null {
  const s = input.trim()
  const fromUrl = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/)
  if (fromUrl) return fromUrl[1]
  return /^[a-zA-Z0-9_-]{20,100}$/.test(s) ? s : null
}

export function spreadsheetUrl(id: string): string {
  return `https://docs.google.com/spreadsheets/d/${id}/edit`
}

/** Tab names in the sheets sometimes carry stray spaces; compare trimmed and case-insensitive. */
export function normaliseTab(name: string): string {
  return name.trim().toLowerCase()
}

export function checkTabs(kind: SourceKind, tabs: string[]): Pick<ConnectionTestResult, 'missingRequired' | 'missingOptional'> {
  const have = new Set(tabs.map(normaliseTab))
  const def = SOURCE_KINDS[kind]
  return {
    missingRequired: def.requiredTabs.filter((t) => !have.has(normaliseTab(t))),
    missingOptional: def.optionalTabs.filter((t) => !have.has(normaliseTab(t))),
  }
}

export type ValidationErrors = Partial<Record<keyof DataSourceInput, string>>

export function validateSourceInput(input: Partial<DataSourceInput>): { ok: true; value: DataSourceInput & { spreadsheetId: string } } | { ok: false; errors: ValidationErrors } {
  const errors: ValidationErrors = {}
  const name = (input.name ?? '').trim()
  if (!name) errors.name = 'Enter a name'
  else if (name.length > 120) errors.name = 'Keep the name under 120 characters'
  if (!input.kind || !(input.kind in SOURCE_KINDS)) errors.kind = 'Choose the report type'
  const spreadsheetId = parseSpreadsheetId(input.spreadsheet ?? '')
  if (!spreadsheetId) errors.spreadsheet = 'Paste the Google Sheets link or its ID'
  const year = Number(input.year)
  if (!Number.isInteger(year) || year < 2020 || year > 2100) errors.year = 'Enter a year such as 2026'
  const team = input.team ?? 'all'
  if (!isTeam(team)) errors.team = 'Choose Internal, Outsource or All teams'
  const description = (input.description ?? '').trim()
  if (description.length > 500) errors.description = 'Keep the description under 500 characters'
  if (Object.keys(errors).length) return { ok: false, errors }
  return {
    ok: true,
    value: {
      name,
      kind: input.kind as SourceKind,
      team: team as Team,
      spreadsheet: input.spreadsheet as string,
      spreadsheetId: spreadsheetId as string,
      year,
      description,
      enabled: input.enabled ?? true,
    },
  }
}
