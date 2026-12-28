/**
 * Google API access with a service account, done entirely server-side.
 *
 * The service account JSON key lives only in the GOOGLE_SA_KEY Worker secret.
 * We sign a short-lived JWT with WebCrypto (RS256), exchange it for an OAuth
 * access token, and cache the token in memory until shortly before it expires.
 * No credential is ever sent to the browser.
 */

const TOKEN_URL = 'https://oauth2.googleapis.com/token'
// Read and write: ICX Automation writes report numbers into the sheets. Google still only lets the
// service account write to sheets shared with it as Editor; Viewer sheets stay read-only.
const SCOPES = ['https://www.googleapis.com/auth/spreadsheets', 'https://www.googleapis.com/auth/drive.metadata.readonly']

interface ServiceAccountKey {
  client_email: string
  private_key: string
  token_uri?: string
}

export class GoogleConfigError extends Error {}

export class GoogleApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

let cached: { token: string; expiresAt: number; email: string } | null = null

/** Google's own explanation of a refused request, e.g. "This operation is not supported for this document". */
async function googleReason(res: Response): Promise<string> {
  try {
    const j = (await res.clone().json()) as { error?: { message?: string } }
    const m = j.error?.message?.trim()
    return m ? ` (Google: ${m.slice(0, 160)})` : ''
  } catch {
    return ''
  }
}

export function parseServiceAccount(raw: string | undefined): ServiceAccountKey {
  if (!raw) throw new GoogleConfigError('The Google service account is not set up yet (GOOGLE_SA_KEY secret is missing).')
  let key: Partial<ServiceAccountKey>
  try {
    key = JSON.parse(raw)
  } catch {
    throw new GoogleConfigError('GOOGLE_SA_KEY is not valid JSON. Paste the whole service account key file as one line.')
  }
  if (!key.client_email || !key.private_key) throw new GoogleConfigError('GOOGLE_SA_KEY is missing client_email or private_key.')
  return key as ServiceAccountKey
}

function b64url(data: ArrayBuffer | Uint8Array | string): string {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function importPrivateKey(pem: string): Promise<CryptoKey> {
  const body = pem
    .replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '')
    .replace(/\\n/g, '')
    .replace(/\s+/g, '')
  const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0))
  return crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
}

export async function getAccessToken(rawKey: string | undefined): Promise<{ token: string; email: string }> {
  const key = parseServiceAccount(rawKey)
  const now = Math.floor(Date.now() / 1000)
  if (cached && cached.email === key.client_email && cached.expiresAt - 60 > now) return { token: cached.token, email: cached.email }

  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = b64url(JSON.stringify({ iss: key.client_email, scope: SCOPES.join(' '), aud: key.token_uri ?? TOKEN_URL, iat: now, exp: now + 3600 }))
  const signingInput = `${header}.${claims}`
  let signature: ArrayBuffer
  try {
    signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', await importPrivateKey(key.private_key), new TextEncoder().encode(signingInput))
  } catch {
    throw new GoogleConfigError('The private key in GOOGLE_SA_KEY could not be read. Re-download the key file and set the secret again.')
  }

  const res = await fetch(key.token_uri ?? TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${signingInput}.${b64url(signature)}` }),
  })
  if (!res.ok) throw new GoogleApiError(`Google refused the service account sign-in (HTTP ${res.status}). Check that the key is current and not deleted.`, res.status)
  const json = (await res.json()) as { access_token: string; expires_in: number }
  cached = { token: json.access_token, expiresAt: now + json.expires_in, email: key.client_email }
  return { token: json.access_token, email: key.client_email }
}

export interface SpreadsheetMeta {
  title: string
  tabs: { title: string; hidden: boolean }[]
}

/** Reads only the spreadsheet title and tab names — no cell data. */
export async function getSpreadsheetMeta(rawKey: string | undefined, spreadsheetId: string): Promise<SpreadsheetMeta> {
  const { token, email } = await getAccessToken(rawKey)
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=properties.title,sheets.properties(title,hidden)`
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
  if (res.status === 403) throw new GoogleApiError(`No access. Share the spreadsheet with ${email} as Viewer, then test again.${await googleReason(res)}`, 403)
  if (res.status === 404) throw new GoogleApiError('Spreadsheet not found. Check the link or ID.', 404)
  if (res.status === 429) throw new GoogleApiError('Google is rate-limiting requests. Wait a minute and try again.', 429)
  if (res.status === 400 && /not supported for this document/i.test(await googleReason(res)))
    throw new GoogleApiError('This file is an Excel (.xlsx) file, not a Google Sheet. Open it → File → Save as Google Sheets, then use the link of the new file.', 400)
  if (!res.ok) throw new GoogleApiError(`Google Sheets returned an error (HTTP ${res.status}).${await googleReason(res)}`, res.status)
  const json = (await res.json()) as { properties?: { title?: string }; sheets?: { properties?: { title?: string; hidden?: boolean } }[] }
  return {
    title: json.properties?.title ?? '(untitled)',
    tabs: (json.sheets ?? []).map((s) => ({ title: s.properties?.title ?? '', hidden: !!s.properties?.hidden })),
  }
}

/** The service account email, for the setup instructions in the UI. Null when not configured. */
export function serviceAccountEmail(rawKey: string | undefined): string | null {
  try {
    return parseServiceAccount(rawKey).client_email
  } catch {
    return null
  }
}

export type SheetCell = string | number | boolean
export interface ValueRange {
  range: string
  values?: SheetCell[][]
}

/**
 * Reads cell values for several ranges in one request. Values come back
 * unformatted (numbers as numbers, dates as serial numbers) so the parsers do
 * not depend on how a cell happens to be formatted in the sheet.
 */
export async function batchGetValues(rawKey: string | undefined, spreadsheetId: string, ranges: string[]): Promise<ValueRange[]> {
  if (!ranges.length) return []
  const { token, email } = await getAccessToken(rawKey)
  const params = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'SERIAL_NUMBER', majorDimension: 'ROWS' })
  for (const r of ranges) params.append('ranges', r)
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchGet?${params}`, { headers: { Authorization: `Bearer ${token}` } })
  if (res.status === 403) throw new GoogleApiError(`No access. Share the spreadsheet with ${email} as Viewer.${await googleReason(res)}`, 403)
  if (res.status === 404) throw new GoogleApiError('Spreadsheet not found. Check the link or ID.', 404)
  if (res.status === 429) throw new GoogleApiError('Google is rate-limiting requests. Try again in a minute.', 429)
  if (!res.ok) throw new GoogleApiError(`Google Sheets returned an error (HTTP ${res.status}).`, res.status)
  const json = (await res.json()) as { valueRanges?: ValueRange[] }
  return json.valueRanges ?? []
}

export interface SheetTabs {
  title: string
  tabs: { title: string; sheetId: number }[]
}

function sheetError(res: Response, email: string, writing: boolean): GoogleApiError {
  if (res.status === 403)
    return new GoogleApiError(writing ? `No permission to edit. Share the spreadsheet with ${email} as Editor.` : `No access. Share the spreadsheet with ${email} as Viewer.`, 403)
  if (res.status === 404) return new GoogleApiError('Spreadsheet not found. Check the link or ID.', 404)
  if (res.status === 429) return new GoogleApiError('Google is rate-limiting requests. Try again in a minute.', 429)
  return new GoogleApiError(`Google Sheets returned an error (HTTP ${res.status}).`, res.status)
}

/** Title and tabs with their numeric IDs (needed to set cell formats). */
export async function getSheetTabs(rawKey: string | undefined, spreadsheetId: string): Promise<SheetTabs> {
  const { token, email } = await getAccessToken(rawKey)
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=properties.title,sheets.properties(title,sheetId)`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) throw sheetError(res, email, false)
  const json = (await res.json()) as { properties?: { title?: string }; sheets?: { properties?: { title?: string; sheetId?: number } }[] }
  return { title: json.properties?.title ?? '(untitled)', tabs: (json.sheets ?? []).map((s) => ({ title: s.properties?.title ?? '', sheetId: s.properties?.sheetId ?? 0 })) }
}

/** Writes values exactly as given (numbers stay numbers, text stays text). Only the listed cells change. */
export async function batchUpdateValues(rawKey: string | undefined, spreadsheetId: string, data: { range: string; values: SheetCell[][] }[]): Promise<void> {
  if (!data.length) return
  const { token, email } = await getAccessToken(rawKey)
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ valueInputOption: 'RAW', data }),
  })
  if (!res.ok) throw sheetError(res, email, true)
}

export interface FormatRange {
  sheetId: number
  /** 0-based, end exclusive */
  startRow: number
  endRow: number
  startCol: number
  endCol: number
  format: { type: 'TEXT' } | { type: 'PERCENT' | 'NUMBER'; pattern: string }
}

/** Sets number formats (e.g. plain text for "6m 8s", 0.00% for CSAT) — the same as Apps Script setNumberFormat. */
export async function setNumberFormats(rawKey: string | undefined, spreadsheetId: string, ranges: FormatRange[]): Promise<void> {
  if (!ranges.length) return
  const { token, email } = await getAccessToken(rawKey)
  const requests = ranges.map((r) => ({
    repeatCell: {
      range: { sheetId: r.sheetId, startRowIndex: r.startRow, endRowIndex: r.endRow, startColumnIndex: r.startCol, endColumnIndex: r.endCol },
      cell: { userEnteredFormat: { numberFormat: r.format.type === 'TEXT' ? { type: 'TEXT' } : { type: r.format.type, pattern: r.format.pattern } } },
      fields: 'userEnteredFormat.numberFormat',
    },
  }))
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ requests }),
  })
  if (!res.ok) throw sheetError(res, email, true)
}
