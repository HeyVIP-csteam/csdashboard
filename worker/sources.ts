/**
 * /api/sources — Data Source Management.
 * Owners and Admins add spreadsheets by link or ID, test the connection,
 * enable/disable and remove them. No spreadsheet is hard-coded anywhere.
 */
import { Hono } from 'hono'
import { checkTabs, SOURCE_KINDS, validateSourceInput, type ConnectionTestResult, type DataSource, type DataSourceInput, type SourceKind, type SourceStatus, type Team } from '../shared/sources'
import { requirePermission } from './auth'
import type { AppEnv } from './env'
import { GoogleApiError, GoogleConfigError, getSpreadsheetMeta, serviceAccountEmail } from './google'

interface Row {
  id: string
  name: string
  kind: SourceKind
  team: Team
  spreadsheet_id: string
  year: number
  description: string
  enabled: number
  status: SourceStatus
  spreadsheet_title: string | null
  last_tested_at: string | null
  last_message: string | null
  last_sync_at: string | null
  last_sync_error?: string | null
  layout?: string | null
  summary?: string | null
  created_at: string
  updated_at: string
}

const toSource = (r: Row): DataSource => ({
  id: r.id,
  name: r.name,
  kind: r.kind,
  team: r.team ?? 'all',
  spreadsheetId: r.spreadsheet_id,
  year: r.year,
  description: r.description,
  enabled: r.enabled === 1,
  status: r.status,
  spreadsheetTitle: r.spreadsheet_title,
  lastTestedAt: r.last_tested_at,
  lastMessage: r.last_message,
  lastSyncAt: r.last_sync_at,
  lastSyncError: r.last_sync_error ?? null,
  layout: r.layout === 'daily' || r.layout === 'weekly' ? r.layout : null,
  summary: r.summary ? (JSON.parse(r.summary) as DataSource['summary']) : null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

async function readBody(c: { req: { json: () => Promise<unknown> } }): Promise<Partial<DataSourceInput> | null> {
  try {
    const body = await c.req.json()
    return body && typeof body === 'object' ? (body as Partial<DataSourceInput>) : null
  } catch {
    return null
  }
}

function isUniqueViolation(e: unknown): boolean {
  return e instanceof Error && /UNIQUE constraint failed/i.test(e.message)
}

const DUPLICATE = { error: 'duplicate', message: 'This spreadsheet is already registered as the same report type for that year.' }

export const sources = new Hono<AppEnv>()

/** Setup info for the UI: whether the service account exists and which email to share sheets with. */
sources.get('/setup', requirePermission('manageSources'), (c) => {
  const email = serviceAccountEmail(c.env.GOOGLE_SA_KEY)
  return c.json({ serviceAccountConfigured: email !== null, serviceAccountEmail: email })
})

sources.get('/', requirePermission('manageSources'), async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT s.*, json_extract(d.rows_json, '$.layout') AS layout, json_extract(d.rows_json, '$.summary') AS summary FROM data_sources s LEFT JOIN source_data d ON d.source_id = s.id ORDER BY s.year DESC, s.kind, s.name",
  ).all<Row>()
  return c.json({ sources: results.map(toSource) })
})

sources.post('/', requirePermission('manageSources'), async (c) => {
  const v = validateSourceInput((await readBody(c)) ?? {})
  if (!v.ok) return c.json({ error: 'invalid', errors: v.errors }, 400)
  const now = new Date().toISOString()
  const id = crypto.randomUUID()
  try {
    await c.env.DB.prepare(
      `INSERT INTO data_sources (id, name, kind, team, spreadsheet_id, year, description, enabled, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'not_tested', ?, ?)`,
    )
      .bind(id, v.value.name, v.value.kind, v.value.team ?? 'all', v.value.spreadsheetId, v.value.year, v.value.description ?? '', v.value.enabled ? 1 : 0, now, now)
      .run()
  } catch (e) {
    if (isUniqueViolation(e)) return c.json(DUPLICATE, 409)
    throw e
  }
  const row = await c.env.DB.prepare('SELECT * FROM data_sources WHERE id = ?').bind(id).first<Row>()
  return c.json({ source: toSource(row!) }, 201)
})

sources.put('/:id', requirePermission('manageSources'), async (c) => {
  const id = c.req.param('id')
  const existing = await c.env.DB.prepare('SELECT * FROM data_sources WHERE id = ?').bind(id).first<Row>()
  if (!existing) return c.json({ error: 'not_found' }, 404)
  const v = validateSourceInput((await readBody(c)) ?? {})
  if (!v.ok) return c.json({ error: 'invalid', errors: v.errors }, 400)
  // Changing which spreadsheet or layout a source points at invalidates its last test.
  const changedTarget = existing.spreadsheet_id !== v.value.spreadsheetId || existing.kind !== v.value.kind || existing.year !== v.value.year || existing.team !== (v.value.team ?? 'all')
  try {
    await c.env.DB.prepare(
      `UPDATE data_sources SET name = ?, kind = ?, team = ?, spreadsheet_id = ?, year = ?, description = ?, enabled = ?,
         status = CASE WHEN ? THEN 'not_tested' ELSE status END,
         spreadsheet_title = CASE WHEN ? THEN NULL ELSE spreadsheet_title END,
         last_message = CASE WHEN ? THEN NULL ELSE last_message END,
         updated_at = ? WHERE id = ?`,
    )
      .bind(
        v.value.name,
        v.value.kind,
        v.value.team ?? 'all',
        v.value.spreadsheetId,
        v.value.year,
        v.value.description ?? '',
        v.value.enabled ? 1 : 0,
        changedTarget ? 1 : 0,
        changedTarget ? 1 : 0,
        changedTarget ? 1 : 0,
        new Date().toISOString(),
        id,
      )
      .run()
  } catch (e) {
    if (isUniqueViolation(e)) return c.json(DUPLICATE, 409)
    throw e
  }
  if (changedTarget) {
    // The stored rows came from the old sheet: drop them so the next sync starts clean.
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM source_data WHERE source_id = ?').bind(id),
      c.env.DB.prepare('UPDATE data_sources SET last_sync_at = NULL, last_sync_error = NULL WHERE id = ?').bind(id),
    ])
  }
  const row = await c.env.DB.prepare('SELECT * FROM data_sources WHERE id = ?').bind(id).first<Row>()
  return c.json({ source: toSource(row!) })
})

sources.patch('/:id/enabled', requirePermission('manageSources'), async (c) => {
  const body = (await readBody(c)) as { enabled?: unknown } | null
  if (typeof body?.enabled !== 'boolean') return c.json({ error: 'invalid', message: 'enabled must be true or false' }, 400)
  const res = await c.env.DB.prepare('UPDATE data_sources SET enabled = ?, updated_at = ? WHERE id = ?')
    .bind(body.enabled ? 1 : 0, new Date().toISOString(), c.req.param('id'))
    .run()
  if (!res.meta.changes) return c.json({ error: 'not_found' }, 404)
  const row = await c.env.DB.prepare('SELECT * FROM data_sources WHERE id = ?').bind(c.req.param('id')).first<Row>()
  return c.json({ source: toSource(row!) })
})

sources.delete('/:id', requirePermission('manageSources'), async (c) => {
  const id = c.req.param('id')
  const [res] = await c.env.DB.batch([c.env.DB.prepare('DELETE FROM data_sources WHERE id = ?').bind(id), c.env.DB.prepare('DELETE FROM source_data WHERE source_id = ?').bind(id)])
  if (!res.meta.changes) return c.json({ error: 'not_found' }, 404)
  return c.json({ ok: true })
})

/** Reads the spreadsheet's title and tab list with the service account and checks the tabs the parser needs. */
sources.post('/:id/test', requirePermission('manageSources'), async (c) => {
  const row = await c.env.DB.prepare('SELECT * FROM data_sources WHERE id = ?').bind(c.req.param('id')).first<Row>()
  if (!row) return c.json({ error: 'not_found' }, 404)

  let result: ConnectionTestResult
  try {
    const meta = await getSpreadsheetMeta(c.env.GOOGLE_SA_KEY, row.spreadsheet_id)
    const found = meta.tabs.map((t) => t.title)
    const { missingRequired, missingOptional } = checkTabs(row.kind, found)
    const def = SOURCE_KINDS[row.kind]
    if (missingRequired!.length) {
      result = {
        ok: false,
        status: 'error',
        spreadsheetTitle: meta.title,
        foundTabs: found,
        missingRequired,
        missingOptional,
        message: `Connected to “${meta.title}”, but it is missing tabs a ${def.label} needs: ${missingRequired!.join(', ')}. Check the report type.`,
      }
    } else if (missingOptional!.length) {
      result = {
        ok: true,
        status: 'warning',
        spreadsheetTitle: meta.title,
        foundTabs: found,
        missingRequired,
        missingOptional,
        message: `Connected to “${meta.title}”. Optional tab not found: ${missingOptional!.join(', ')}.`,
      }
    } else {
      result = {
        ok: true,
        status: 'connected',
        spreadsheetTitle: meta.title,
        foundTabs: found,
        missingRequired,
        missingOptional,
        message: `Connected to “${meta.title}”. All ${def.requiredTabs.length + def.optionalTabs.length} expected tabs found.`,
      }
    }
  } catch (e) {
    if (e instanceof GoogleConfigError || e instanceof GoogleApiError) result = { ok: false, status: 'error', message: e.message }
    else {
      console.error('Connection test failed', e)
      result = { ok: false, status: 'error', message: 'Could not reach Google Sheets. Try again in a moment.' }
    }
  }

  await c.env.DB.prepare('UPDATE data_sources SET status = ?, spreadsheet_title = COALESCE(?, spreadsheet_title), last_tested_at = ?, last_message = ?, updated_at = updated_at WHERE id = ?')
    .bind(result.status, result.spreadsheetTitle ?? null, new Date().toISOString(), result.message, row.id)
    .run()
  const updated = await c.env.DB.prepare('SELECT * FROM data_sources WHERE id = ?').bind(row.id).first<Row>()
  return c.json({ result, source: toSource(updated!) })
})
