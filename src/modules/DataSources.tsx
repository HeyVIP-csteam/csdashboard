import { useCallback, useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import { Check, CircleAlert, CircleCheck, CircleDashed, Copy, ExternalLink, Gauge, KeyRound, Loader2, Lock, MessagesSquare, Pencil, Plug, Plus, ShieldAlert, Trash2, TriangleAlert } from 'lucide-react'
import { SOURCE_KINDS, parseSpreadsheetId, spreadsheetUrl, type DataSource, type DataSourceInput, type SourceKind, type SourceStatus, type ValidationErrors } from '../../shared/sources'
import { ApiError, detectMode, sourcesClient, type ApiMode, type SetupInfo } from '../lib/sourcesApi'
import { fmtTimestamp } from '../lib/format'
import { Badge, Button, Card, EmptyState, Field, Hint, inputClass } from '../components/ui/primitives'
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

function SourceForm({ initial, presetKind, onCancel, onSubmit }: { initial?: DataSource; presetKind?: SourceKind; onCancel: () => void; onSubmit: (input: Partial<DataSourceInput>, andTest: boolean) => Promise<ValidationErrors | string | null> }) {
  const [f, setF] = useState<FormState>(() =>
    initial ? { name: initial.name, kind: initial.kind, spreadsheet: initial.spreadsheetId, year: String(initial.year), description: initial.description, enabled: initial.enabled } : { ...emptyForm(), kind: presetKind ?? '', name: presetKind ? `INR ${SOURCE_KINDS[presetKind].label} ${THIS_YEAR}` : '' },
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
      title={initial ? 'Edit sheet' : presetKind ? `Connect ${SOURCE_KINDS[presetKind].label}` : 'Connect sheet'}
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

function IconButton({ label, onClick, disabled, children, tone }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode; tone?: 'bad' }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className={clsx('flex h-8 w-8 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-canvas disabled:opacity-40', tone === 'bad' ? 'hover:text-bad' : 'hover:text-ink')}
    >
      {children}
    </button>
  )
}

function SourceRow({ s, busy, onTest, onEdit, onToggle, onRemove }: { s: DataSource; busy: boolean; onTest: () => void; onEdit: () => void; onToggle: (v: boolean) => void; onRemove: () => void }) {
  const [confirming, setConfirming] = useState(false)
  const st = STATUS[s.status]
  const showMessage = s.lastMessage && (s.status === 'error' || s.status === 'warning')
  return (
    <li className="py-3.5 first:pt-0 last:pb-0">
      <div className="flex items-start justify-between gap-3">
        <div className={clsx('min-w-0', !s.enabled && 'opacity-55')}>
          <div className="flex items-center gap-2">
            <span className="text-[15px] font-semibold tabular-nums text-ink">{s.year}</span>
            <Badge tone={st.tone} icon={st.icon}>
              {st.label}
            </Badge>
            {!s.enabled && <Badge>Paused</Badge>}
          </div>
          <a href={spreadsheetUrl(s.spreadsheetId)} target="_blank" rel="noopener noreferrer" className="mt-1 flex min-w-0 items-center gap-1 text-xs text-ink-2 hover:text-accent" title={s.spreadsheetId}>
            <span className="truncate">{s.spreadsheetTitle || s.name}</span>
            <ExternalLink size={11} className="shrink-0" />
          </a>
        </div>
        {!confirming && (
          <div className="flex shrink-0 items-center gap-0.5">
            <IconButton label={s.status === 'not_tested' ? 'Connect' : 'Test connection'} onClick={onTest} disabled={busy}>
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Plug size={15} />}
            </IconButton>
            <IconButton label="Edit" onClick={onEdit}>
              <Pencil size={15} />
            </IconButton>
            <IconButton label="Remove" onClick={() => setConfirming(true)} tone="bad">
              <Trash2 size={15} />
            </IconButton>
          </div>
        )}
      </div>
      {showMessage && <p className={clsx('mt-2 rounded-md px-2.5 py-1.5 text-[11px]', s.status === 'error' ? 'bg-bad-soft text-bad' : 'bg-warn-soft text-warn')}>{s.lastMessage}</p>}
      {confirming ? (
        <div className="mt-3 flex items-center justify-end gap-2">
          <span className="text-xs text-ink-2">Remove this sheet?</span>
          <Button variant="ghost" onClick={() => setConfirming(false)}>
            Keep
          </Button>
          <Button variant="danger" onClick={onRemove} disabled={busy}>
            Remove
          </Button>
        </div>
      ) : (
        <div className="mt-3 flex items-center justify-between border-t border-line pt-2.5">
          <span className="text-[11px] text-ink-3">{s.lastTestedAt ? `Checked ${fmtTimestamp(s.lastTestedAt)}` : 'Not checked yet'}</span>
          <label className="flex items-center gap-2 text-[11px] text-ink-2">
            Sync
            <Toggle checked={s.enabled} onChange={onToggle} label={`${s.enabled ? 'Pause' : 'Resume'} sync for ${s.name}`} disabled={busy} />
          </label>
        </div>
      )}
    </li>
  )
}

const KIND_ICON: Record<SourceKind, React.ReactNode> = {
  chat_report: <MessagesSquare size={16} />,
  skill_report: <Gauge size={16} />,
  mistake_report: <ShieldAlert size={16} />,
}

function ServiceAccountBar({ setup, mode }: { setup: SetupInfo | null; mode: ApiMode }) {
  const [copied, setCopied] = useState(false)
  const email = setup?.serviceAccountEmail
  const ready = mode === 'server' && setup?.serviceAccountConfigured
  return (
    <Card bodyClassName="flex flex-wrap items-center gap-x-4 gap-y-2 !py-3.5">
      <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
        <KeyRound size={15} className="text-ink-3" /> Service account
        <Hint text="Share each Google Sheet with this email as Viewer. The key is stored as the Cloudflare secret GOOGLE_SA_KEY." />
      </div>
      <Badge tone={ready ? 'good' : 'warn'} icon={ready ? <CircleCheck size={12} /> : <TriangleAlert size={12} />}>
        {ready ? 'Ready' : mode === 'browser' ? 'Preview' : 'Not configured'}
      </Badge>
      {email && (
        <div className="flex min-w-0 items-center gap-1.5 sm:ml-auto">
          <code className="min-w-0 truncate rounded-md bg-canvas px-2 py-1 text-[11px] text-ink ring-1 ring-line">{email}</code>
          <IconButton
            label={copied ? 'Copied' : 'Copy email'}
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
            {copied ? <Check size={14} className="text-good" /> : <Copy size={14} />}
          </IconButton>
        </div>
      )}
    </Card>
  )
}

export function DataSourcesPage() {
  const [mode, setMode] = useState<ApiMode | null>(null)
  const [setup, setSetup] = useState<SetupInfo | null>(null)
  const [list, setList] = useState<DataSource[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [needsSignIn, setNeedsSignIn] = useState(false)
  const [editing, setEditing] = useState<DataSource | { kind: SourceKind } | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ tone: 'bad'; text: string } | null>(null)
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
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) setNeedsSignIn(true)
      else setLoadError(e instanceof Error ? e.message : 'Could not load data sources')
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
      setNotice(null)
      void result
    } catch (e) {
      setNotice({ tone: 'bad', text: e instanceof Error ? e.message : 'Test failed' })
    } finally {
      setBusyId(null)
    }
  }

  const submit = async (input: Partial<DataSourceInput>, andTest: boolean): Promise<ValidationErrors | string | null> => {
    if (!client) return 'Not ready'
    try {
      const saved = editing && 'id' in editing ? await client.update(editing.id, input) : await client.create(input)
      replace(saved)
      setEditing(null)
            if (andTest) await runTest(saved.id)
      return null
    } catch (e) {
      if (e instanceof ApiError && e.fieldErrors) return e.fieldErrors
      return e instanceof Error ? e.message : 'Could not save'
    }
  }

  const byKind = useMemo(() => {
    const out = {} as Record<SourceKind, DataSource[]>
    for (const k of Object.keys(SOURCE_KINDS) as SourceKind[]) out[k] = (list ?? []).filter((s) => s.kind === k).sort((a, b) => b.year - a.year)
    return out
  }, [list])

  const toggle = async (s: DataSource, v: boolean) => {
    if (!client) return
    setBusyId(s.id)
    try {
      replace(await client.setEnabled(s.id, v))
    } catch (e) {
      setNotice({ tone: 'bad', text: e instanceof Error ? e.message : 'Could not update' })
    } finally {
      setBusyId(null)
    }
  }

  const remove = async (s: DataSource) => {
    if (!client) return
    setBusyId(s.id)
    try {
      await client.remove(s.id)
      setList((prev) => (prev ?? []).filter((x) => x.id !== s.id))
    } catch (e) {
      setNotice({ tone: 'bad', text: e instanceof Error ? e.message : 'Could not remove' })
    } finally {
      setBusyId(null)
    }
  }

  return (
    <>
      {mode === 'browser' && (
        <div className="mb-4 rounded-lg border border-warn/25 bg-warn-soft px-4 py-2.5 text-xs text-warn">
          <strong className="font-semibold">Preview mode</strong> — sources are saved in this browser only and cannot connect.
        </div>
      )}

      {notice && (
        <div role="status" className="mb-4 flex items-start justify-between gap-3 rounded-lg bg-bad-soft px-4 py-2.5 text-xs text-bad">
          <span>{notice.text}</span>
          <button className="shrink-0 opacity-70 hover:opacity-100" onClick={() => setNotice(null)} aria-label="Dismiss">
            ✕
          </button>
        </div>
      )}

      {needsSignIn ? (
        <Card>
          <EmptyState icon={<Lock size={22} />} title="Sign-in required" />
        </Card>
      ) : loadError ? (
        <Card>
          <EmptyState icon={<CircleAlert size={22} />} title="Could not load data sources">
            {loadError}
            <div className="mt-3">
              <Button onClick={refresh}>Try again</Button>
            </div>
          </EmptyState>
        </Card>
      ) : list === null ? (
        <Card>
          <div className="flex items-center gap-2 py-6 text-xs text-ink-3">
            <Loader2 size={14} className="animate-spin" /> Loading…
          </div>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          {(Object.keys(SOURCE_KINDS) as SourceKind[]).map((k) => {
            const items = byKind[k]
            return (
              <Card
                key={k}
                className="flex flex-col"
                bodyClassName="flex flex-1 flex-col"
                title={
                  <span className="flex items-center gap-2">
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent-soft text-accent">{KIND_ICON[k]}</span>
                    {SOURCE_KINDS[k].label}
                  </span>
                }
                hint={SOURCE_KINDS[k].description}
                action={
                  items.length > 0 ? (
                    <IconButton label="Add another year" onClick={() => setEditing({ kind: k })}>
                      <Plus size={15} />
                    </IconButton>
                  ) : (
                    <span className="block h-8" />
                  )
                }
              >
                <div className="mt-1 flex flex-1 flex-col border-t border-line pt-3.5">
                  {items.length === 0 ? (
                    <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-line-strong py-7">
                      <span className="text-xs text-ink-3">No sheet connected</span>
                      <Button variant="primary" onClick={() => setEditing({ kind: k })} disabled={!client}>
                        <Plus size={14} /> Connect sheet
                      </Button>
                    </div>
                  ) : (
                    <ul className="divide-y divide-line">
                      {items.map((s) => (
                        <SourceRow key={s.id} s={s} busy={busyId === s.id} onTest={() => runTest(s.id)} onEdit={() => setEditing(s)} onToggle={(v) => toggle(s, v)} onRemove={() => remove(s)} />
                      ))}
                    </ul>
                  )}
                </div>
              </Card>
            )
          })}
        </div>
      )}

      <div className="mt-4">
        <ServiceAccountBar setup={setup} mode={mode ?? 'browser'} />
      </div>

      {editing && <SourceForm initial={'id' in editing ? editing : undefined} presetKind={'id' in editing ? undefined : editing.kind} onCancel={() => setEditing(null)} onSubmit={submit} />}
    </>
  )
}
