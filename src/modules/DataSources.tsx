import { useCallback, useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import {
  Check,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Copy,
  ExternalLink,
  Gauge,
  History as HistoryIcon,
  KeyRound,
  Loader2,
  Lock,
  MessagesSquare,
  Pencil,
  Plug,
  Plus,
  Save,
  ShieldAlert,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react'
import { SOURCE_KINDS, TEAMS, spreadsheetUrl, type DataSource, type SourceKind, type SourceStatus, type Team } from '../../shared/sources'
import { ApiError, detectMode, sourcesClient, type ApiMode, type SetupInfo } from '../lib/sourcesApi'
import { fmtInt, fmtTimestamp } from '../lib/format'
import { api } from '../lib/api'
import { useSession } from '../state/session'
import { DataTable } from '../components/ui/DataTable'
import { Modal } from '../components/ui/Modal'
import { useData } from '../state/data'
import { Badge, Button, Card, EmptyState, Hint, PageHeader, Segmented, inputClass } from '../components/ui/primitives'

const STATUS: Record<
  SourceStatus,
  {
    label: string
    tone: 'neutral' | 'good' | 'warn' | 'bad'
    icon: React.ReactNode
  }
> = {
  not_tested: {
    label: 'Not checked',
    tone: 'neutral',
    icon: <CircleDashed size={12} />,
  },
  connected: {
    label: 'Connected',
    tone: 'good',
    icon: <CircleCheck size={12} />,
  },
  warning: {
    label: 'Check tabs',
    tone: 'warn',
    icon: <TriangleAlert size={12} />,
  },
  error: { label: 'Failed', tone: 'bad', icon: <CircleAlert size={12} /> },
}

const THIS_YEAR = new Date().getFullYear()

const KIND_ICON: Record<SourceKind, React.ReactNode> = {
  chat_report: <MessagesSquare size={19} />,
  skill_report: <Gauge size={19} />,
  mistake_report: <ShieldAlert size={19} />,
}

const TEAM_TINT: Record<Team, string> = {
  all: 'bg-accent-soft text-accent',
  internal: 'bg-accent-soft text-accent',
  outsource: 'bg-orange-soft text-orange',
}
const TEAM_PILL: Record<Team, string> = {
  all: 'bg-canvas text-ink-2 ring-1 ring-line',
  internal: 'bg-accent-soft text-accent',
  outsource: 'bg-orange-soft text-orange',
}

type Client = ReturnType<typeof sourcesClient>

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

/** Icon tile for a report, tinted by team. */
function KindIcon({ kind, team }: { kind: SourceKind; team: Team }) {
  return <span className={clsx('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', TEAM_TINT[team])}>{KIND_ICON[kind]}</span>
}

function TeamPill({ team }: { team: Team }) {
  return <span className={clsx('rounded-full px-2 py-0.5 text-[11px] font-semibold', TEAM_PILL[team])}>{TEAMS[team]}</span>
}

const nameFor = (kind: SourceKind, team: Team, year: number) => `INR ${SOURCE_KINDS[kind].label}${team === 'all' ? '' : ` ${TEAMS[team]}`} ${year}`

const cardClass = 'flex flex-col gap-3.5 rounded-2xl border border-line bg-surface p-5 shadow-card'

function SourceCard({ s, client, onSaved, onRemoved }: { s: DataSource; client: Client | null; onSaved: (s: DataSource) => void; onRemoved: () => void }) {
  const team = s.team ?? 'all'
  const daily = s.kind === 'skill_report' && s.layout === 'daily'
  const st = STATUS[s.status]
  const [editing, setEditing] = useState(false)
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState<'save' | 'test' | 'toggle' | 'remove' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)

  const run = async (what: NonNullable<typeof busy>, fn: () => Promise<void>) => {
    setBusy(what)
    setError(null)
    try {
      await fn()
    } catch (e) {
      if (e instanceof ApiError && e.fieldErrors) setError(Object.values(e.fieldErrors)[0] ?? e.message)
      else setError(e instanceof Error ? e.message : 'Action failed')
    } finally {
      setBusy(null)
    }
  }
  const test = async () => {
    if (!client) return
    onSaved((await client.test(s.id)).source)
  }
  const saveLink = () =>
    run('save', async () => {
      if (!client) return
      const saved = await client.update(s.id, {
        name: s.name,
        kind: s.kind,
        team,
        spreadsheet: link,
        year: s.year,
        description: s.description,
        enabled: s.enabled,
      })
      onSaved(saved)
      setEditing(false)
      await test()
    })

  const message = error ?? (s.status === 'error' || s.status === 'warning' ? s.lastMessage : null) ?? s.lastSyncError ?? null
  const { dataset, syncing } = useData()
  const notes = (dataset.warnings ?? []).filter((w) => w.source === s.id).map((w) => w.message)

  return (
    <div className={clsx(cardClass, !s.enabled && 'opacity-70')}>
      <div className="flex items-start justify-between gap-3">
        <KindIcon kind={s.kind} team={team} />
        <div className="flex items-center gap-1.5">
          {!s.enabled && <Badge>Paused</Badge>}
          <Badge tone={st.tone} icon={st.icon}>
            {st.label}
          </Badge>
        </div>
      </div>

      <div>
        <div className="text-[15px] font-semibold text-ink">{daily ? 'Daily Skill report' : SOURCE_KINDS[s.kind].label}</div>
        <div className="mt-1.5 flex items-center gap-2">
          {daily ? <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">Team from sheet</span> : <TeamPill team={team} />}
          <span className="text-xs font-medium text-ink-2">{s.year}</span>
          {daily && <span className="text-[11px] text-ink-3">daily rows</span>}
        </div>
        {daily && s.summary && (
          <p className="mt-1.5 text-xs text-ink-2">
            {s.summary.agents} agents · {s.summary.internal} Internal (CX) · {s.summary.outsource} Outsource (INDIA) · {s.summary.days} {s.summary.days === 1 ? 'day' : 'days'}
          </p>
        )}
      </div>

      {editing ? (
        <div className="space-y-2">
          <input
            autoFocus
            value={link}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && link.trim() && saveLink()}
            placeholder="https://docs.google.com/spreadsheets/d/…"
            aria-label="Google Sheet link"
            spellCheck={false}
            className={clsx(inputClass, 'h-9 text-[13px]', error && 'border-bad')}
          />
          {error && <p className="text-[11px] text-bad">{error}</p>}
        </div>
      ) : (
        <div className="rounded-lg bg-canvas px-3 py-2.5 text-xs">
          <a
            href={spreadsheetUrl(s.spreadsheetId)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-w-0 items-center gap-1 font-medium text-accent hover:underline"
            title={s.spreadsheetId}
          >
            <span className="truncate">{s.spreadsheetTitle || 'Open sheet'}</span>
            <ExternalLink size={11} className="shrink-0" />
          </a>
          {message ? (
            <p className={clsx('mt-1', error || s.status === 'error' ? 'text-bad' : 'text-warn')}>{message}</p>
          ) : (
            <p className="mt-1 text-ink-2">{s.lastSyncAt ? `Synced ${fmtTimestamp(s.lastSyncAt)}` : syncing ? 'Syncing…' : s.lastTestedAt ? 'Not synced yet' : 'Not checked yet'}</p>
          )}
        </div>
      )}

      {notes.length > 0 && !editing && (
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-warn">
          <TriangleAlert size={12} /> {notes.length} data {notes.length === 1 ? 'note' : 'notes'}
          <Hint text={notes.join('\n')} />
        </div>
      )}

      <div className="mt-auto flex items-center gap-2">
        {confirming ? (
          <>
            <span className="flex-1 text-xs text-ink-2">Remove this sheet?</span>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Keep
            </Button>
            <Button
              variant="danger"
              disabled={busy !== null}
              onClick={() =>
                run('remove', async () => {
                  if (client) {
                    await client.remove(s.id)
                    onRemoved()
                  }
                })
              }
            >
              Remove
            </Button>
          </>
        ) : editing ? (
          <>
            <Button variant="primary" className="flex-1 justify-center whitespace-nowrap" onClick={saveLink} disabled={busy !== null || !link.trim() || !client}>
              {busy === 'save' ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save & connect
            </Button>
            <Button
              className="flex-1 justify-center whitespace-nowrap"
              onClick={() => {
                setEditing(false)
                setError(null)
              }}
            >
              Cancel
            </Button>
          </>
        ) : (
          <>
            <Button className="flex-1 justify-center whitespace-nowrap" onClick={() => run('test', test)} disabled={busy !== null || !client}>
              {busy === 'test' ? <Loader2 size={14} className="animate-spin" /> : <Plug size={14} />} Test
            </Button>
            <Button
              className="flex-1 justify-center whitespace-nowrap"
              onClick={() => {
                setLink(spreadsheetUrl(s.spreadsheetId))
                setEditing(true)
              }}
              disabled={!client}
            >
              <Pencil size={14} /> Change link
            </Button>
            <span className="ml-1 flex items-center" title={s.enabled ? 'Included in sync' : 'Sync paused'}>
              <Toggle
                checked={s.enabled}
                onChange={(v) =>
                  run('toggle', async () => {
                    if (client) onSaved(await client.setEnabled(s.id, v))
                  })
                }
                label={`${s.enabled ? 'Pause' : 'Resume'} sync`}
                disabled={busy !== null}
              />
            </span>
            <IconButton label="Remove" tone="bad" onClick={() => setConfirming(true)}>
              <Trash2 size={15} />
            </IconButton>
          </>
        )}
      </div>
    </div>
  )
}

function AddCard({ client, team: presetTeam, year: presetYear, onSaved }: { client: Client | null; team: Team; year: number; onSaved: (s: DataSource) => void }) {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<SourceKind>('skill_report')
  const [team, setTeam] = useState<Team>(presetTeam)
  const [year, setYear] = useState(String(presetYear))
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const start = () => {
    setTeam(presetTeam === 'all' ? 'internal' : presetTeam)
    setKind('skill_report')
    setYear(String(presetYear))
    setLink('')
    setError(null)
    setOpen(true)
  }

  const save = async () => {
    if (!client) return
    setBusy(true)
    setError(null)
    try {
      const saved = await client.create({
        name: nameFor(kind, team, Number(year)),
        kind,
        team,
        spreadsheet: link,
        year: Number(year),
        enabled: true,
      })
      onSaved(saved)
      setOpen(false)
      try {
        onSaved((await client.test(saved.id)).source)
      } catch {
        /* the card shows the untested state; Test retries */
      }
    } catch (e) {
      if (e instanceof ApiError && e.fieldErrors) setError(Object.values(e.fieldErrors)[0] ?? e.message)
      else setError(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setBusy(false)
    }
  }

  if (!open)
    return (
      <button
        type="button"
        onClick={start}
        disabled={!client}
        className="flex min-h-[120px] sm:min-h-[248px] flex-col items-center justify-center gap-2.5 rounded-2xl border-[1.5px] border-dashed border-line-strong text-[13px] font-semibold text-ink-2 transition-colors hover:border-accent hover:text-accent disabled:opacity-50"
      >
        <span className="flex h-10 w-10 items-center justify-center rounded-full border border-line-strong bg-surface text-accent">
          <Plus size={18} />
        </span>
        Add sheet
      </button>
    )

  return (
    <form
      className={cardClass}
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <div className="flex items-center justify-between">
        <span className="text-[15px] font-semibold text-ink">Add sheet</span>
        <IconButton label="Cancel" onClick={() => setOpen(false)}>
          <X size={15} />
        </IconButton>
      </div>
      <label className="block text-xs font-medium text-ink-2">
        Report
        <select
          className={clsx(inputClass, 'mt-1 h-9')}
          value={kind}
          onChange={(e) => {
            const k = e.target.value as SourceKind
            setKind(k)
            if (k === 'chat_report') setTeam('all')
          }}
        >
          {(Object.keys(SOURCE_KINDS) as SourceKind[]).map((k) => (
            <option key={k} value={k}>
              {SOURCE_KINDS[k].label}
            </option>
          ))}
        </select>
      </label>
      {kind === 'skill_report' && <p className="-mt-1 text-[11px] text-ink-3">2027 DAILY SKILL REPORT: choose All teams — its Team column (CX / INDIA) decides Internal or Outsource.</p>}
      <div className="grid grid-cols-[1fr_88px] gap-2">
        <label className="block text-xs font-medium text-ink-2">
          Team
          <select className={clsx(inputClass, 'mt-1 h-9')} value={team} onChange={(e) => setTeam(e.target.value as Team)}>
            {(Object.keys(TEAMS) as Team[]).map((t) => (
              <option key={t} value={t}>
                {TEAMS[t]}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-medium text-ink-2">
          Year
          <input type="number" min={2020} max={2100} className={clsx(inputClass, 'mt-1 h-9')} value={year} onChange={(e) => setYear(e.target.value)} />
        </label>
      </div>
      <label className="block text-xs font-medium text-ink-2">
        Google Sheet link
        <input
          className={clsx(inputClass, 'mt-1 h-9 text-[13px]', error && 'border-bad')}
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder="https://docs.google.com/spreadsheets/d/…"
          spellCheck={false}
          autoComplete="off"
        />
      </label>
      {error && <p className="text-[11px] text-bad">{error}</p>}
      <Button type="submit" variant="primary" className="mt-auto justify-center" disabled={busy || !link.trim() || !client}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save & connect
      </Button>
    </form>
  )
}

export function DataSourcesPage() {
  const [mode, setMode] = useState<ApiMode | null>(null)
  const [setup, setSetup] = useState<SetupInfo | null>(null)
  const [list, setList] = useState<DataSource[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [needsSignIn, setNeedsSignIn] = useState(false)
  const [teamFilter, setTeamFilter] = useState<Team>('all')
  const [year, setYear] = useState(THIS_YEAR)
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

  const years = useMemo(() => [...new Set([THIS_YEAR, ...(list ?? []).map((s) => s.year)])].sort((a, b) => b - a), [list])
  const kindOrder = Object.keys(SOURCE_KINDS) as SourceKind[]
  const teamOrder: Team[] = ['all', 'internal', 'outsource']
  const shown = useMemo(
    () =>
      (list ?? [])
        .filter((s) => s.year === year && (teamFilter === 'all' || (s.team ?? 'all') === teamFilter || (s.team ?? 'all') === 'all'))
        .sort((a, b) => kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind) || teamOrder.indexOf(a.team ?? 'all') - teamOrder.indexOf(b.team ?? 'all')),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [list, year, teamFilter],
  )

  return (
    <>
      <PageHeader
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              value={teamFilter}
              onChange={setTeamFilter}
              options={[
                { value: 'all', label: 'All' },
                { value: 'internal', label: 'Internal' },
                { value: 'outsource', label: 'Outsource' },
              ]}
            />
            <div className="w-24">
              <select className={clsx(inputClass, 'h-9 font-semibold')} value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Year">
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
            <SyncHistoryButton />
          </div>
        }
      />

      {mode === 'browser' && (
        <div className="mb-4 rounded-lg border border-warn/25 bg-warn-soft px-4 py-2.5 text-xs text-warn">
          <strong className="font-semibold">Preview mode</strong> — sheets are saved in this browser only and cannot connect.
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
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((s) => (
            <SourceCard key={s.id} s={s} client={client} onSaved={replace} onRemoved={() => setList((prev) => (prev ?? []).filter((x) => x.id !== s.id))} />
          ))}
          <AddCard key={`${teamFilter}-${year}`} client={client} team={teamFilter} year={year} onSaved={replace} />
        </div>
      )}

      <div className="mt-4">
        <ServiceAccountBar setup={setup} mode={mode ?? 'browser'} />
      </div>
    </>
  )
}

interface LogRow {
  id: number
  source_id: string
  name: string | null
  started_at: string
  finished_at: string
  ok: number
  trigger: 'manual' | 'auto'
  row_count: number
  message: string | null
}

/** Toolbar button that opens the last 50 sync attempts in a pop-up, newest first. */
export function SyncHistoryButton() {
  const { mode, can } = useSession()
  const { syncing, dataset } = useData()
  const [open, setOpen] = useState(false)
  const [log, setLog] = useState<LogRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const allowed = mode === 'signedIn' && can('viewLogs')

  useEffect(() => {
    if (!allowed || !open || syncing) return
    setLog(null)
    api<{ log: LogRow[] }>('/api/sync/log')
      .then((r) => {
        setLog(r.log)
        setError(null)
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load the sync history'))
  }, [allowed, open, syncing, dataset.freshness.lastAttempt])

  if (!allowed) return null
  const seconds = (r: LogRow) => Math.max(0, Math.round((Date.parse(r.finished_at) - Date.parse(r.started_at)) / 1000))
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <HistoryIcon size={14} /> Sync history
      </Button>
      {open && (
        <Modal
          title="Sync history"
          description="Every time a sheet was read: by the Refresh button (Manual) or automatically (Auto). Last 50 entries."
          onClose={() => setOpen(false)}
          width="max-w-5xl"
        >
          {error ? (
            <p className="text-xs text-bad">{error}</p>
          ) : log === null ? (
            <div className="flex items-center gap-2 py-4 text-xs text-ink-3">
              <Loader2 size={14} className="animate-spin" /> Loading…
            </div>
          ) : (
            <DataTable
              dense
              rows={log}
              rowKey={(r) => String(r.id)}
              empty="No syncs yet. Press Refresh in the top bar."
              columns={[
                { key: 'time', header: 'Time', className: 'w-[17%]', render: (r) => fmtTimestamp(r.finished_at), sortValue: (r) => r.finished_at },
                { key: 'sheet', header: 'Sheet', className: 'w-[24%]', render: (r) => <span className="font-medium text-ink">{r.name ?? 'Removed sheet'}</span>, sortValue: (r) => r.name ?? '' },
                { key: 'trigger', header: 'Type', className: 'w-[9%]', render: (r) => (r.trigger === 'manual' ? 'Manual' : 'Auto') },
                {
                  key: 'result',
                  header: 'Result',
                  className: 'w-[11%]',
                  render: (r) =>
                    r.ok ? (
                      <Badge tone="good" icon={<CircleCheck size={12} />}>
                        Success
                      </Badge>
                    ) : (
                      <Badge tone="bad" icon={<CircleAlert size={12} />}>
                        Failed
                      </Badge>
                    ),
                  sortValue: (r) => r.ok,
                },
                { key: 'rows', header: 'Rows', align: 'right', className: 'w-[8%]', render: (r) => (r.ok ? fmtInt(r.row_count) : '–'), sortValue: (r) => r.row_count },
                { key: 'took', header: 'Took', align: 'right', className: 'w-[8%]', render: (r) => `${seconds(r)}s`, sortValue: (r) => seconds(r) },
                { key: 'msg', header: 'Details', className: '!whitespace-normal min-w-[260px]', render: (r) => <span className={r.ok ? 'text-ink-2' : 'text-bad'}>{r.message ?? '–'}</span> },
              ]}
              defaultSort={{ key: 'time', dir: 'desc' }}
            />
          )}
        </Modal>
      )}
    </>
  )
}
