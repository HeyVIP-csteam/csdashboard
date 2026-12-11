import { useCallback, useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import { CircleAlert, CircleCheck, CircleDashed, Copy, Database, ExternalLink, KeyRound, Loader2, Pencil, Plug, Plus, Share2, Trash2, TriangleAlert } from 'lucide-react'
import { SOURCE_KINDS, parseSpreadsheetId, spreadsheetUrl, type DataSource, type DataSourceInput, type SourceKind, type SourceStatus, type ValidationErrors } from '../../shared/sources'
import { ApiError, detectMode, sourcesClient, type ApiMode, type SetupInfo } from '../lib/sourcesApi'
import { fmtTimestamp } from '../lib/format'
import { Badge, Button, Card, EmptyState, Field, PageHeader, inputClass } from '../components/ui/primitives'
import { Modal } from '../components/ui/Modal'

const STATUS: Record<SourceStatus, { label: string; tone: 'neutral' | 'good' | 'warn' | 'bad'; icon: React.ReactNode }> = {
  not_tested: { label: 'Not tested', tone: 'neutral', icon: <CircleDashed size={12} /> },
  connected: { label: 'Connected', tone: 'good', icon: <CircleCheck size={12} /> },
  warning: { label: 'Connected · check', tone: 'warn', icon: <TriangleAlert size={12} /> },
  error: { label: 'Connection failed', tone: 'bad', icon: <CircleAlert size={12} /> },
}

const THIS_YEAR = new Date().getFullYear()

interface FormState {
  name: string
  kind: SourceKind | ''
  spreadsheet: string
  year: string
  description: string
  enabled: boolean
}

const emptyForm = (): FormState => ({ name: '', kind: '', spreadsheet: '', year: String(THIS_YEAR), description: '', enabled: true })

function SourceForm({ initial, onCancel, onSubmit }: { initial?: DataSource; onCancel: () => void; onSubmit: (input: Partial<DataSourceInput>, andTest: boolean) => Promise<ValidationErrors | string | null> }) {
  const [f, setF] = useState<FormState>(() =>
    initial ? { name: initial.name, kind: initial.kind, spreadsheet: initial.spreadsheetId, year: String(initial.year), description: initial.description, enabled: initial.enabled } : emptyForm(),
  )
  const [errors, setErrors] = useState<ValidationErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [nameTouched, setNameTouched] = useState(!!initial)
  const parsed = parseSpreadsheetId(f.spreadsheet)

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    setF((prev) => {
      const next = { ...prev, [k]: v }
      // Suggest a name from the report type and year until the user types their own.
      if (!nameTouched && (k === 'kind' || k === 'year') && next.kind) next.name = `INR ${SOURCE_KINDS[next.kind].label} ${next.year}`
      return next
    })
  }

  const submit = async (andTest: boolean) => {
    setBusy(true)
    setFormError(null)
    const res = await onSubmit({ name: f.name, kind: (f.kind || undefined) as SourceKind, spreadsheet: f.spreadsheet, year: Number(f.year), description: f.description, enabled: f.enabled }, andTest)
    setBusy(false)
    if (typeof res === 'string') setFormError(res)
    else if (res) setErrors(res)
  }

  const err = (k: keyof ValidationErrors) => errors[k] && <span className="mt-1 block text-[11px] text-bad">{errors[k]}</span>

  return (
    <Modal
      title={initial ? 'Edit data source' : 'Add data source'}
      description="Paste the Google Sheets link. The sheet itself is not changed."
      onClose={onCancel}
      footer={
        <>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => submit(false)} disabled={busy}>
            Save
          </Button>
          <Button variant="primary" onClick={() => submit(true)} disabled={busy}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Plug size={14} />}
            Save & connect
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          submit(true)
        }}
      >
        <Field label="Report type">
          <select className={clsx(inputClass, errors.kind && 'border-bad')} value={f.kind} onChange={(e) => set('kind', e.target.value as SourceKind)}>
            <option value="">Choose…</option>
            {(Object.keys(SOURCE_KINDS) as SourceKind[]).map((k) => (
              <option key={k} value={k}>
                {SOURCE_KINDS[k].label}
              </option>
            ))}
          </select>
          {f.kind && <span className="mt-1 block text-[11px] text-ink-3">{SOURCE_KINDS[f.kind].description}</span>}
          {err('kind')}
        </Field>

        <div>
          <Field label="Google Sheets link or ID">
            <input
              className={clsx(inputClass, errors.spreadsheet && 'border-bad')}
              value={f.spreadsheet}
              onChange={(e) => set('spreadsheet', e.target.value)}
              placeholder="https://docs.google.com/spreadsheets/d/…"
              spellCheck={false}
              autoComplete="off"
            />
          </Field>
          {f.spreadsheet && !errors.spreadsheet && (
            <span className={clsx('mt-1 block break-all text-[11px]', parsed ? 'text-ink-3' : 'text-warn')}>{parsed ? `Spreadsheet ID: ${parsed}` : 'This does not look like a Google Sheets link or ID yet.'}</span>
          )}
          {err('spreadsheet')}
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-2">
            <Field label="Name">
              <input
                className={clsx(inputClass, errors.name && 'border-bad')}
                value={f.name}
                onChange={(e) => {
                  setNameTouched(true)
                  set('name', e.target.value)
                }}
                placeholder="INR Weekly & monthly chat report 2026"
              />
            </Field>
            {err('name')}
          </div>
          <div>
            <Field label="Year">
              <input className={clsx(inputClass, errors.year && 'border-bad')} type="number" min={2020} max={2100} value={f.year} onChange={(e) => set('year', e.target.value)} />
            </Field>
            {err('year')}
          </div>
        </div>

        <div>
          <Field label="Description (optional)">
            <textarea className={clsx(inputClass, 'min-h-16')} value={f.description} onChange={(e) => set('description', e.target.value)} placeholder="Who updates it, how often…" />
          </Field>
          {err('description')}
        </div>

        <label className="flex items-center gap-2 text-[13px] text-ink">
          <input type="checkbox" checked={f.enabled} onChange={(e) => set('enabled', e.target.checked)} className="accent-accent" />
          Enabled — include this source when data is synced
        </label>

        {formError && <p className="rounded-lg bg-bad-soft px-3 py-2 text-xs text-bad">{formError}</p>}
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}

function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={clsx('relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50', checked ? 'bg-good' : 'bg-line-strong')}
    >
      <span className={clsx('inline-block h-4 w-4 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-4.5' : 'translate-x-0.5')} />
    </button>
  )
}

function SourceRow({ s, busy, onTest, onEdit, onToggle, onRemove }: { s: DataSource; busy: boolean; onTest: () => void; onEdit: () => void; onToggle: (v: boolean) => void; onRemove: () => void }) {
  const [confirming, setConfirming] = useState(false)
  const st = STATUS[s.status]
  return (
    <li className={clsx('flex flex-col gap-3 py-4 lg:flex-row lg:items-start', !s.enabled && 'opacity-60')}>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-semibold text-ink">{s.name}</span>
          <Badge tone={st.tone} icon={st.icon}>
            {st.label}
          </Badge>
          {!s.enabled && <Badge>Disabled</Badge>}
        </div>
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-2">
          <span>{SOURCE_KINDS[s.kind].label}</span>
          <span className="text-ink-3">·</span>
          <span>{s.year}</span>
          {s.spreadsheetTitle && (
            <>
              <span className="text-ink-3">·</span>
              <span className="truncate">“{s.spreadsheetTitle}”</span>
            </>
          )}
        </div>
        <a href={spreadsheetUrl(s.spreadsheetId)} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex max-w-full items-center gap-1 break-all text-[11px] text-ink-3 hover:text-accent">
          {s.spreadsheetId} <ExternalLink size={10} className="shrink-0" />
        </a>
        {s.lastMessage && <p className={clsx('mt-2 text-xs', s.status === 'error' ? 'text-bad' : s.status === 'warning' ? 'text-warn' : 'text-ink-2')}>{s.lastMessage}</p>}
        {s.lastTestedAt && <p className="mt-1 text-[11px] text-ink-3">Last tested {fmtTimestamp(s.lastTestedAt)}</p>}
        {s.description && <p className="mt-1 text-[11px] text-ink-3">{s.description}</p>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {confirming ? (
          <>
            <span className="text-xs text-ink-2">Remove this source?</span>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Keep
            </Button>
            <Button variant="danger" onClick={onRemove} disabled={busy}>
              Remove
            </Button>
          </>
        ) : (
          <>
            <Toggle checked={s.enabled} onChange={onToggle} label={`${s.enabled ? 'Disable' : 'Enable'} ${s.name}`} disabled={busy} />
            <Button onClick={onTest} disabled={busy}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Plug size={14} />}
              {s.status === 'not_tested' ? 'Connect' : 'Test again'}
            </Button>
            <Button variant="ghost" onClick={onEdit} aria-label={`Edit ${s.name}`}>
              <Pencil size={14} />
            </Button>
            <Button variant="ghost" onClick={() => setConfirming(true)} aria-label={`Remove ${s.name}`}>
              <Trash2 size={14} />
            </Button>
          </>
        )}
      </div>
    </li>
  )
}

function SetupCard({ setup, mode }: { setup: SetupInfo | null; mode: ApiMode }) {
  const [copied, setCopied] = useState(false)
  const email = setup?.serviceAccountEmail
  return (
    <Card title="Connection setup" subtitle="How the dashboard reads your sheets securely">
      <ol className="grid gap-4 text-xs text-ink-2 md:grid-cols-3">
        <li className="flex gap-2.5">
          <KeyRound size={16} className="mt-0.5 shrink-0 text-ink-3" />
          <div>
            <strong className="text-ink">1. Service account</strong>
            {mode === 'browser' ? (
              <p className="mt-0.5">Configured on the server. Not available in this preview.</p>
            ) : setup?.serviceAccountConfigured ? (
              <p className="mt-0.5 text-good">Ready.</p>
            ) : (
              <p className="mt-0.5">Not set up yet. A Google service account key must be added as the server secret GOOGLE_SA_KEY. It is never stored in code or shown in the browser.</p>
            )}
          </div>
        </li>
        <li className="flex gap-2.5">
          <Share2 size={16} className="mt-0.5 shrink-0 text-ink-3" />
          <div>
            <strong className="text-ink">2. Share each spreadsheet</strong>
            {email ? (
              <>
                <p className="mt-0.5">In Google Sheets → Share, add this email as Viewer:</p>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <code className="min-w-0 truncate rounded bg-canvas px-1.5 py-0.5 text-[11px] text-ink">{email}</code>
                  <button
                    className="rounded p-1 text-ink-3 hover:bg-canvas hover:text-ink"
                    aria-label="Copy email"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(email)
                        setCopied(true)
                        setTimeout(() => setCopied(false), 1500)
                      } catch {
                        /* clipboard blocked */
                      }
                    }}
                  >
                    <Copy size={12} />
                  </button>
                  {copied && <span className="text-[11px] text-good">Copied</span>}
                </div>
              </>
            ) : (
              <p className="mt-0.5">Once the service account exists, its email appears here. Share each sheet with it as Viewer; “Anyone with the link” can then be turned off.</p>
            )}
          </div>
        </li>
        <li className="flex gap-2.5">
          <Plug size={16} className="mt-0.5 shrink-0 text-ink-3" />
          <div>
            <strong className="text-ink">3. Add & connect</strong>
            <p className="mt-0.5">Add a source with its link, choose the report type, then Connect. The test reads only the title and tab names and checks the tabs the report needs.</p>
          </div>
        </li>
      </ol>
    </Card>
  )
}

export function DataSourcesPage() {
  const [mode, setMode] = useState<ApiMode | null>(null)
  const [setup, setSetup] = useState<SetupInfo | null>(null)
  const [list, setList] = useState<DataSource[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [editing, setEditing] = useState<DataSource | 'new' | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ tone: 'good' | 'bad' | 'neutral'; text: string } | null>(null)
  const client = useMemo(() => (mode ? sourcesClient(mode) : null), [mode])

  useEffect(() => {
    detectMode().then(setMode)
  }, [])

  const refresh = useCallback(async () => {
    if (!client) return
    try {
      const [s, items] = await Promise.all([client.setup(), client.list()])
      setSetup(s)
      setList(items)
      setLoadError(null)
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load data sources')
    }
  }, [client])

  useEffect(() => {
    refresh()
  }, [refresh])

  const replace = (s: DataSource) => setList((prev) => (prev ? (prev.some((x) => x.id === s.id) ? prev.map((x) => (x.id === s.id ? s : x)) : [...prev, s]) : [s]))

  const runTest = async (id: string) => {
    if (!client) return
    setBusyId(id)
    try {
      const { result, source } = await client.test(id)
      replace(source)
      // Errors and warnings are shown on the source row itself; only confirm success up here.
      setNotice(result.ok ? { tone: 'good', text: result.message } : result.status === 'not_tested' ? { tone: 'neutral', text: result.message } : null)
    } catch (e) {
      setNotice({ tone: 'bad', text: e instanceof Error ? e.message : 'Test failed' })
    } finally {
      setBusyId(null)
    }
  }

  const submit = async (input: Partial<DataSourceInput>, andTest: boolean): Promise<ValidationErrors | string | null> => {
    if (!client) return 'Not ready'
    try {
      const saved = editing && editing !== 'new' ? await client.update(editing.id, input) : await client.create(input)
      replace(saved)
      setEditing(null)
      setNotice({ tone: 'neutral', text: `Saved “${saved.name}”.` })
      if (andTest) await runTest(saved.id)
      return null
    } catch (e) {
      if (e instanceof ApiError && e.fieldErrors) return e.fieldErrors
      return e instanceof Error ? e.message : 'Could not save'
    }
  }

  const grouped = useMemo(() => {
    const years = [...new Set((list ?? []).map((s) => s.year))].sort((a, b) => b - a)
    return years.map((y) => ({ year: y, items: (list ?? []).filter((s) => s.year === y) }))
  }, [list])

  return (
    <>
      <PageHeader
        title="Data Sources"
        description="Add each Google Sheet by pasting its link. Next year’s sheets are added the same way — no code changes."
        actions={
          <Button variant="primary" onClick={() => setEditing('new')} disabled={!client}>
            <Plus size={14} /> Add data source
          </Button>
        }
      />

      {mode === 'browser' && (
        <div className="mb-4 rounded-lg border border-warn/25 bg-warn-soft px-4 py-2.5 text-xs text-warn">
          <strong className="font-semibold">Preview mode.</strong> This design preview has no server: sources you add are kept in this browser only, and Connect cannot reach Google. On the deployed dashboard they are saved on the server and tested for real.
        </div>
      )}

      {notice && (
        <div role="status" className={clsx('mb-4 flex items-start justify-between gap-3 rounded-lg px-4 py-2.5 text-xs', notice.tone === 'good' ? 'bg-good-soft text-good' : notice.tone === 'bad' ? 'bg-bad-soft text-bad' : 'bg-canvas text-ink-2 ring-1 ring-line')}>
          <span>{notice.text}</span>
          <button className="shrink-0 opacity-70 hover:opacity-100" onClick={() => setNotice(null)} aria-label="Dismiss">
            ✕
          </button>
        </div>
      )}

      <Card title="Sources" subtitle="Grouped by year">
        {loadError ? (
          <EmptyState icon={<CircleAlert size={22} />} title="Could not load data sources">
            {loadError}
            <div className="mt-3">
              <Button onClick={refresh}>Try again</Button>
            </div>
          </EmptyState>
        ) : list === null ? (
          <div className="flex items-center gap-2 py-8 text-xs text-ink-3">
            <Loader2 size={14} className="animate-spin" /> Loading…
          </div>
        ) : list.length === 0 ? (
          <EmptyState icon={<Database size={22} />} title="No data sources yet">
            Add the three INR sheets: Weekly & monthly chat report, Skill report and Mistake report.
            <div className="mt-3">
              <Button variant="primary" onClick={() => setEditing('new')}>
                <Plus size={14} /> Add data source
              </Button>
            </div>
          </EmptyState>
        ) : (
          <div className="space-y-6">
            {grouped.map((g) => (
              <div key={g.year}>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">{g.year}</div>
                <ul className="divide-y divide-line">
                  {g.items.map((s) => (
                    <SourceRow
                      key={s.id}
                      s={s}
                      busy={busyId === s.id}
                      onTest={() => runTest(s.id)}
                      onEdit={() => setEditing(s)}
                      onToggle={async (v) => {
                        if (!client) return
                        setBusyId(s.id)
                        try {
                          replace(await client.setEnabled(s.id, v))
                        } catch (e) {
                          setNotice({ tone: 'bad', text: e instanceof Error ? e.message : 'Could not update' })
                        } finally {
                          setBusyId(null)
                        }
                      }}
                      onRemove={async () => {
                        if (!client) return
                        setBusyId(s.id)
                        try {
                          await client.remove(s.id)
                          setList((prev) => (prev ?? []).filter((x) => x.id !== s.id))
                          setNotice({ tone: 'neutral', text: `Removed “${s.name}”.` })
                        } catch (e) {
                          setNotice({ tone: 'bad', text: e instanceof Error ? e.message : 'Could not remove' })
                        } finally {
                          setBusyId(null)
                        }
                      }}
                    />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="mt-4">
        <SetupCard setup={setup} mode={mode ?? 'browser'} />
      </div>

      {editing && <SourceForm initial={editing === 'new' ? undefined : editing} onCancel={() => setEditing(null)} onSubmit={submit} />}
    </>
  )
}
