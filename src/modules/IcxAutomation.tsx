import { useCallback, useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import {
  CalendarClock,
  CalendarDays,
  CalendarRange,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Eye,
  EyeOff,
  FileInput,
  History as HistoryIcon,
  KeyRound,
  Loader2,
  Play,
  Plug,
  Plus,
  RotateCcw,
  Save,
  SkipForward,
  Square,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import {
  CSAT_DISPLAY_LABELS,
  JOB_LABELS,
  IMPORT_SCRIPT_LABELS,
  importFromAppsScript,
  type ImportScriptKind,
  missingForJob,
  type CsatDisplay,
  type IcxConfig,
  type IcxConfigErrors,
  type IcxJobKind,
  type IcxJobStatus,
  type IcxJobView,
  type IcxSkillTarget,
  type IcxStatus,
  type IcxUnitView,
} from '../../shared/icx'
import { api, ApiError, post } from '../lib/api'
import { fmtTimestamp } from '../lib/format'
import { DataTable } from '../components/ui/DataTable'
import { Modal } from '../components/ui/Modal'
import { Badge, Button, Card, EmptyState, Field, PageHeader, Segmented, inputClass } from '../components/ui/primitives'

const STATUS_BADGE: Record<IcxJobStatus, { label: string; tone: 'neutral' | 'accent' | 'good' | 'warn' | 'bad' }> = {
  running: { label: 'Running', tone: 'accent' },
  done: { label: 'Done', tone: 'good' },
  partial: { label: 'Needs retry', tone: 'warn' },
  failed: { label: 'Failed', tone: 'bad' },
  cancelled: { label: 'Stopped', tone: 'neutral' },
}

const UNIT_ICON: Record<IcxUnitView['state'], React.ReactNode> = {
  waiting: <CircleDashed size={14} className="text-ink-3" />,
  running: <Loader2 size={14} className="animate-spin text-accent" />,
  ok: <CircleCheck size={14} className="text-good" />,
  warn: <TriangleAlert size={14} className="text-warn" />,
  failed: <CircleAlert size={14} className="text-bad" />,
  skipped: <SkipForward size={14} className="text-ink-3" />,
}

const hourLabel = (h: number) => `${String(h).padStart(2, '0')}:00`
const thisMonth = () => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  return { month: p.slice(0, 7), today: p }
}
const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')

// ─────────────────────────── page ───────────────────────────

export function IcxAutomationPage() {
  const [st, setSt] = useState<IcxStatus | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [job, setJob] = useState<IcxJobView | null>(null)
  const [dialog, setDialog] = useState<{ kind: IcxJobKind; mode: 'date' | 'month'; dryRun: boolean } | null>(null)
  const [details, setDetails] = useState<IcxJobView | null>(null)
  const [runError, setRunError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const s = await api<IcxStatus>('/api/icx')
      setSt(s)
      setLoadError(null)
      if (s.active) setJob((j) => (j && j.id === s.active!.id ? j : s.active))
    } catch (e) {
      setLoadError(errText(e))
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  // Drive the running job one step at a time while this page is open.
  const jobId = job?.status === 'running' ? job.id : null
  useEffect(() => {
    if (!jobId) return
    let alive = true
    ;(async () => {
      let status: IcxJobStatus = 'running'
      let before = ''
      while (alive && status === 'running') {
        try {
          const cur = (await post<{ job: IcxJobView }>(`/api/icx/jobs/${jobId}/step`)).job
          status = cur.status
          if (!alive) break
          setJob(cur)
          const now = JSON.stringify(cur.units)
          if (now === before && status === 'running') await new Promise((r) => setTimeout(r, 3000)) // another request holds the step
          before = now
        } catch (e) {
          if (alive) setRunError(errText(e))
          await new Promise((r) => setTimeout(r, 5000))
        }
      }
      if (alive) void load()
    })()
    return () => {
      alive = false
    }
  }, [jobId, load])

  const start = async (body: Record<string, unknown>) => {
    setRunError(null)
    try {
      const r = await post<{ job: IcxJobView }>('/api/icx/jobs', body)
      setJob(r.job)
      setDialog(null)
      void load()
    } catch (e) {
      setRunError(errText(e))
      throw e
    }
  }

  const stop = async () => {
    if (!job) return
    await post(`/api/icx/jobs/${job.id}/cancel`)
    setJob({ ...job, status: 'cancelled' })
    void load()
  }

  if (loadError && !st)
    return (
      <EmptyState icon={<CircleAlert size={22} />} title="Could not load ICX Automation">
        {loadError}
      </EmptyState>
    )
  if (!st)
    return (
      <div className="flex h-40 items-center justify-center text-ink-3">
        <Loader2 className="animate-spin" size={18} />
      </div>
    )

  const busy = !!job && job.status === 'running'
  const canRun = (kind: IcxJobKind) => !!st.login && !missingForJob(st.config, kind).length
  const lastOf = (kind: IcxJobKind) => st.history.find((h) => h.kind === kind && h.status !== 'running')

  return (
    <>
      <PageHeader
        actions={
          <>
            <span className="text-xs text-ink-3">{st.config.autoEnabled ? `Automatic run every day at ${hourLabel(st.config.autoHour)} (GMT+8)` : 'Automatic run is off'}</span>
            <RunHistoryButton history={st.history} onRefresh={() => void load()} onOpen={async (id) => setDetails((await api<{ job: IcxJobView }>(`/api/icx/jobs/${id}`)).job)} />
          </>
        }
      />
      <div className="space-y-4">
        <SetupChecklist st={st} />

        {job && (
          <RunPanel
            job={job}
            onStop={stop}
            onClose={() => setJob(null)}
            onRetry={() => start({ kind: job.kind, retryOf: job.id }).catch(() => undefined)}
            onDetails={async () => setDetails((await api<{ job: IcxJobView }>(`/api/icx/jobs/${job.id}`)).job)}
          />
        )}
        {runError && (
          <div className="flex items-start gap-2 rounded-lg border border-bad/30 bg-bad-soft px-3 py-2 text-[13px] text-bad">
            <CircleAlert size={15} className="mt-0.5 shrink-0" /> {runError}
          </div>
        )}

        <div className="grid gap-4 lg:grid-cols-2">
          <LoginCard st={st} onChange={setSt} />
          <ScheduleCard st={st} onChange={setSt} />
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <JobCard
            title="Daily chat report · Bot vs Agent"
            subtitle="Agent-handled and bot-only chats per brand, per day → “Day -N” row of the month tab"
            sheets={st.targets.filter((t) => t.kind === 'chat_report')}
            last={lastOf('daily')}
            disabled={busy || !canRun('daily')}
            buttons={[
              { label: 'Run yesterday', icon: <Play size={14} />, onClick: () => start({ kind: 'daily', mode: 'yesterday' }).catch(() => undefined) },
              { label: 'Run a date…', icon: <CalendarDays size={14} />, onClick: () => setDialog({ kind: 'daily', mode: 'date', dryRun: false }) },
              { label: 'Run a month…', icon: <CalendarRange size={14} />, onClick: () => setDialog({ kind: 'daily', mode: 'month', dryRun: false }) },
              { label: 'Test (no write)…', icon: <Eye size={14} />, onClick: () => setDialog({ kind: 'daily', mode: 'date', dryRun: true }) },
            ]}
          />
          <JobCard
            title="Skill report · Internal and Outsource"
            subtitle="Weekly Total Chat, FRT, MRT, AHT and CSAT per agent → each ICX team to its own sheet, agents matched by name"
            sheets={st.targets.filter((t) => t.kind === 'skill_report')}
            last={lastOf('skill')}
            disabled={busy || !canRun('skill')}
            buttons={[
              { label: 'Run this month', icon: <Play size={14} />, onClick: () => start({ kind: 'skill', month: thisMonth().month }).catch(() => undefined) },
              { label: 'Run a month…', icon: <CalendarRange size={14} />, onClick: () => setDialog({ kind: 'skill', mode: 'month', dryRun: false }) },
              { label: 'Test (no write)…', icon: <Eye size={14} />, onClick: () => setDialog({ kind: 'skill', mode: 'month', dryRun: true }) },
            ]}
          />
        </div>

        <ConfigCard st={st} onChange={setSt} />
      </div>

      {dialog && <RunDialog {...dialog} onClose={() => setDialog(null)} onStart={start} />}
      {details && <DetailsModal job={details} onClose={() => setDetails(null)} />}
    </>
  )
}

// ─────────────────────────── setup checklist ───────────────────────────

function SetupChecklist({ st }: { st: IcxStatus }) {
  const cronOk = !!st.lastCronAt && Date.now() - Date.parse(st.lastCronAt) < 2.5 * 3600_000
  const items = [
    { ok: st.hasKey, text: 'ICX_KEY secret added in Cloudflare (encrypts the ICX login)' },
    { ok: !missingForJob(st.config, 'daily').length || !missingForJob(st.config, 'skill').length, text: 'ICX settings filled in (address, workspace, brands, teams) — Settings below' },
    { ok: !!st.login, text: 'ICX login saved and tested' },
    {
      ok: st.targets.some((t) => t.kind === 'chat_report') && st.targets.some((t) => t.kind === 'skill_report'),
      text: 'Daily chat report and Skill report sheets connected in Data Sources (shared as Editor)',
    },
    { ok: st.hasCron && cronOk, text: 'Cron Worker set up (CRON_SECRET) — needed only for the automatic run' },
  ]
  if (items.every((i) => i.ok)) return null
  return (
    <Card title="Set up" subtitle="A few one-time steps. docs/DEPLOYMENT.md has the details.">
      <ul className="grid gap-1.5 sm:grid-cols-2">
        {items.map((i) => (
          <li key={i.text} className="flex items-start gap-2 text-[13px]">
            {i.ok ? <CircleCheck size={15} className="mt-0.5 shrink-0 text-good" /> : <CircleDashed size={15} className="mt-0.5 shrink-0 text-ink-3" />}
            <span className={i.ok ? 'text-ink-3' : 'text-ink'}>{i.text}</span>
          </li>
        ))}
      </ul>
    </Card>
  )
}

// ─────────────────────────── login ───────────────────────────

function LoginCard({ st, onChange }: { st: IcxStatus; onChange: (s: IcxStatus) => void }) {
  const [editing, setEditing] = useState(!st.login)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)

  const save = async () => {
    setBusy(true)
    setMsg(null)
    try {
      onChange(await api<IcxStatus>('/api/icx/login', { method: 'PUT', body: JSON.stringify({ email, password }) }))
      setPassword('')
      setEditing(false)
      setMsg({ ok: true, text: 'ICX login works and is saved.' })
    } catch (e) {
      setMsg({ ok: false, text: errText(e) })
    } finally {
      setBusy(false)
    }
  }
  const test = async () => {
    setBusy(true)
    setMsg(null)
    try {
      const r = await post<{ message: string }>('/api/icx/login/test')
      setMsg({ ok: true, text: r.message })
    } catch (e) {
      setMsg({ ok: false, text: errText(e) })
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    onChange(await api<IcxStatus>('/api/icx/login', { method: 'DELETE' }))
    setConfirmRemove(false)
    setEditing(true)
    setMsg(null)
  }

  return (
    <Card
      title={
        <span className="flex items-center gap-1.5">
          <KeyRound size={14} /> ICX login
        </span>
      }
      subtitle="The account the dashboard signs in with. The password is encrypted and can't be viewed again — only replaced."
    >
      {!st.hasKey && (
        <p className="mb-3 rounded-lg bg-warn-soft px-3 py-2 text-xs text-warn">
          Add the ICX_KEY secret in Cloudflare first (Pages project → Settings → Variables and Secrets), then save the login here.
        </p>
      )}
      {st.login && !editing ? (
        <div className="space-y-3">
          <div className="flex items-center gap-3 rounded-lg border border-line px-3 py-2.5">
            <Plug size={16} className="text-good" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium text-ink">{st.login.email}</div>
              <div className="text-xs tracking-widest text-ink-3">●●●●●●●●●●</div>
            </div>
            <span className="text-[11px] text-ink-3">Saved {fmtTimestamp(st.login.savedAt)}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={test} disabled={busy}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Plug size={14} />} Test login
            </Button>
            <Button onClick={() => setEditing(true)}>Change</Button>
            <Button variant="danger" onClick={() => setConfirmRemove(true)}>
              Remove
            </Button>
          </div>
        </div>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <Field label="ICX email">
            <input className={inputClass} type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" />
          </Field>
          <Field label="ICX password">
            <div className="relative">
              <input className={clsx(inputClass, 'pr-9')} type={show ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              <button
                type="button"
                onClick={() => setShow((s) => !s)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-3 hover:text-ink"
                aria-label={show ? 'Hide password' : 'Show password'}
              >
                {show ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </Field>
          <div className="flex gap-2">
            <Button variant="primary" type="submit" disabled={busy || !email || !password}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Test and save
            </Button>
            {st.login && (
              <Button type="button" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            )}
          </div>
        </form>
      )}
      {msg && <p className={clsx('mt-3 text-xs', msg.ok ? 'text-good' : 'text-bad')}>{msg.text}</p>}
      {confirmRemove && (
        <Modal
          title="Remove the ICX login?"
          description="Runs stop working until a login is saved again."
          onClose={() => setConfirmRemove(false)}
          footer={
            <>
              <Button onClick={() => setConfirmRemove(false)}>Cancel</Button>
              <Button variant="danger" onClick={remove}>
                Remove
              </Button>
            </>
          }
        >
          <p className="text-[13px] text-ink-2">The saved email and encrypted password are deleted from the dashboard.</p>
        </Modal>
      )}
    </Card>
  )
}

// ─────────────────────────── schedule ───────────────────────────

function ScheduleCard({ st, onChange }: { st: IcxStatus; onChange: (s: IcxStatus) => void }) {
  const [enabled, setEnabled] = useState(st.config.autoEnabled)
  const [hour, setHour] = useState(st.config.autoHour)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  useEffect(() => {
    setEnabled(st.config.autoEnabled)
    setHour(st.config.autoHour)
  }, [st.config.autoEnabled, st.config.autoHour])
  const dirty = enabled !== st.config.autoEnabled || hour !== st.config.autoHour
  const cronOk = !!st.lastCronAt && Date.now() - Date.parse(st.lastCronAt) < 2.5 * 3600_000

  const save = async () => {
    setBusy(true)
    setMsg(null)
    try {
      onChange(await api<IcxStatus>('/api/icx/config', { method: 'PUT', body: JSON.stringify({ ...st.config, autoEnabled: enabled, autoHour: hour }) }))
      setMsg({ ok: true, text: 'Saved' })
    } catch (e) {
      setMsg({ ok: false, text: errText(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card
      title={
        <span className="flex items-center gap-1.5">
          <CalendarClock size={14} /> Automatic run
        </span>
      }
      subtitle="Runs once a day by itself. Time is Taipei time (GMT+8)."
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <Segmented
            value={enabled ? 'on' : 'off'}
            onChange={(v) => setEnabled(v === 'on')}
            options={[
              { value: 'on', label: 'On' },
              { value: 'off', label: 'Off' },
            ]}
          />
          <label className="flex items-center gap-2 whitespace-nowrap text-[13px] text-ink-2">
            Every day at
            <select className={clsx(inputClass, 'w-28')} value={hour} onChange={(e) => setHour(Number(e.target.value))} disabled={!enabled}>
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {hourLabel(h)}
                </option>
              ))}
            </select>
          </label>
          <Button variant="primary" onClick={save} disabled={!dirty || busy}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save
          </Button>
          {msg && <span className={clsx('text-xs', msg.ok ? 'text-good' : 'text-bad')}>{msg.text}</span>}
        </div>
        <ul className="space-y-1 text-xs text-ink-3">
          <li>• Daily chat report: the day before — the 1st’s numbers on the 2nd, the 2nd’s on the 3rd, and so on.</li>
          <li>• Skill report: once a week, when a week has finished — Week 1 (1-7) on the 8th, Week 2 on the 15th, Week 3 on the 22nd, Week 4 (22-end) on the 1st of the next month.</li>
          <li>• A missed run, or one waiting for a sheet to be connected, is filled in the next time (up to 31 days and 8 weeks).</li>
          <li>• Finished sheets are re-read so the dashboard shows the new numbers.</li>
        </ul>
        <div className="flex items-center gap-2 text-xs">
          {cronOk ? <CircleCheck size={14} className="text-good" /> : <CircleDashed size={14} className="text-ink-3" />}
          <span className={cronOk ? 'text-ink-2' : 'text-ink-3'}>
            {cronOk
              ? `Cron Worker connected · last check ${fmtTimestamp(st.lastCronAt)}`
              : st.hasCron
                ? 'Waiting for the first check from the cron Worker (it runs every hour)'
                : 'Cron Worker not set up yet — the automatic run needs it'}
          </span>
        </div>
        {st.lastAutoDate && <p className="text-xs text-ink-3">Last automatic run: {st.lastAutoDate}</p>}
      </div>
    </Card>
  )
}

// ─────────────────────────── job cards ───────────────────────────

function JobCard({
  title,
  subtitle,
  sheets,
  last,
  buttons,
  disabled,
}: {
  title: string
  subtitle: string
  sheets: IcxStatus['targets']
  last?: IcxJobView
  buttons: { label: string; icon: React.ReactNode; onClick: () => void }[]
  disabled: boolean
}) {
  return (
    <Card title={title} subtitle={subtitle} action={last && <Badge tone={STATUS_BADGE[last.status].tone}>{`Last: ${STATUS_BADGE[last.status].label}`}</Badge>}>
      <div className="space-y-3">
        <div className="space-y-1">
          {sheets.length ? (
            sheets.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate text-ink-2">→ {s.name}</span>
                <span className="shrink-0 text-ink-3">
                  {s.team === 'internal' ? 'Internal' : s.team === 'outsource' ? 'Outsource' : 'All teams'} · {s.year}
                </span>
              </div>
            ))
          ) : (
            <p className="text-xs text-warn">No sheet of this type in Data Sources yet.</p>
          )}
        </div>
        {last && (
          <p className="text-xs text-ink-3">
            {last.trigger === 'auto' ? 'Automatic' : last.dryRun ? 'Test' : 'Manual'} · {last.label} · {fmtTimestamp(last.finishedAt ?? last.createdAt)}
            {last.message ? ` — ${last.message}` : ''}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {buttons.map((b) => (
            <Button key={b.label} onClick={b.onClick} disabled={disabled}>
              {b.icon} {b.label}
            </Button>
          ))}
        </div>
      </div>
    </Card>
  )
}

function RunDialog({
  kind,
  mode: initialMode,
  dryRun: initialDry,
  onClose,
  onStart,
}: {
  kind: IcxJobKind
  mode: 'date' | 'month'
  dryRun: boolean
  onClose: () => void
  onStart: (b: Record<string, unknown>) => Promise<void>
}) {
  const { month, today } = thisMonth()
  const [mode, setMode] = useState<'date' | 'month'>(kind === 'skill' ? 'month' : initialMode)
  const [date, setDate] = useState(today)
  const [m, setM] = useState(month)
  const [dryRun, setDryRun] = useState(initialDry)
  const [target, setTarget] = useState<IcxSkillTarget>('both')
  const [force, setForce] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const submit = async () => {
    setBusy(true)
    setErr(null)
    try {
      await onStart(kind === 'daily' ? { kind, mode, date, month: m, dryRun } : { kind, month: m, skillTarget: target, force, dryRun })
    } catch (e) {
      setErr(errText(e))
      setBusy(false)
    }
  }

  return (
    <Modal
      title={`${dryRun ? 'Test' : 'Run'} — ${JOB_LABELS[kind]}`}
      description={dryRun ? 'Reads ICX and shows what would be written next to what the sheet has now. Nothing is written.' : 'Reads ICX and writes into the sheet.'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={submit} disabled={busy}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : dryRun ? <Eye size={14} /> : <Play size={14} />} {dryRun ? 'Start test' : 'Start'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {kind === 'daily' && (
          <Segmented
            value={mode}
            onChange={setMode}
            options={[
              { value: 'date', label: 'One date' },
              { value: 'month', label: 'Whole month' },
            ]}
          />
        )}
        {kind === 'daily' && mode === 'date' ? (
          <Field label="Date">
            <input type="date" className={inputClass} value={date} max={today} onChange={(e) => setDate(e.target.value)} />
          </Field>
        ) : (
          <Field label="Month" hint={kind === 'daily' ? 'The current month runs up to today. Days run one at a time.' : 'Weeks: 1-7 / 8-14 / 15-21 / 22-end. Weeks not started yet are skipped.'}>
            <input type="month" className={inputClass} value={m} max={month} onChange={(e) => setM(e.target.value)} />
          </Field>
        )}
        {kind === 'skill' && (
          <>
            <Field label="Write to">
              <Segmented
                value={target}
                onChange={setTarget}
                options={[
                  { value: 'both', label: 'Internal and Outsource' },
                  { value: 'internal', label: 'Internal only' },
                  { value: 'outsource', label: 'Outsource only' },
                ]}
              />
            </Field>
            <label className="flex items-start gap-2 text-[13px] text-ink-2">
              <input type="checkbox" className="mt-0.5" checked={force} onChange={(e) => setForce(e.target.checked)} />
              <span>
                Re-run filled weeks
                <span className="block text-xs text-ink-3">Weeks that ended 2+ days ago and already have numbers are skipped unless this is ticked.</span>
              </span>
            </label>
          </>
        )}
        <label className="flex items-center gap-2 text-[13px] text-ink-2">
          <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} /> Test only — write nothing
        </label>
        {err && <p className="text-xs text-bad">{err}</p>}
      </div>
    </Modal>
  )
}

// ─────────────────────────── running job ───────────────────────────

function RunPanel({ job, onStop, onClose, onRetry, onDetails }: { job: IcxJobView; onStop: () => void; onClose: () => void; onRetry: () => void; onDetails: () => void }) {
  const done = job.units.filter((u) => u.state !== 'waiting' && u.state !== 'running').length
  const pct = job.units.length ? (done / job.units.length) * 100 : 100
  const running = job.status === 'running'
  const retryable = !running && job.units.some((u) => u.state === 'failed' || (u.state === 'warn' && u.failedBrands?.length))
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          {running ? <Loader2 size={14} className="animate-spin text-accent" /> : null}
          {job.dryRun ? 'Test' : 'Run'} — {JOB_LABELS[job.kind]} · {job.label}
        </span>
      }
      subtitle={
        running
          ? done === job.units.length
            ? 'All written — re-reading the sheets so the dashboard shows the new numbers…'
            : `${done} / ${job.units.length} done — you can leave this page; the run continues at the next hourly check`
          : (job.message ?? undefined)
      }
      action={<Badge tone={STATUS_BADGE[job.status].tone}>{STATUS_BADGE[job.status].label}</Badge>}
    >
      <div className="mb-3 h-2 overflow-hidden rounded-full bg-canvas">
        <div className={clsx('h-full transition-all', job.status === 'failed' ? 'bg-bad' : job.status === 'partial' ? 'bg-warn' : 'bg-good')} style={{ width: `${pct}%` }} />
      </div>
      <ul className="max-h-72 space-y-1 overflow-y-auto pr-1">
        {job.units.map((u) => (
          <li key={u.key} className="flex items-start gap-2 text-[13px]">
            <span className="mt-0.5 shrink-0">{UNIT_ICON[u.state]}</span>
            <span className="w-36 shrink-0 font-medium text-ink">{u.label}</span>
            <span className={clsx('min-w-0 break-words', u.state === 'failed' ? 'text-bad' : u.state === 'warn' ? 'text-warn' : 'text-ink-3')}>{u.text}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        {running && (
          <Button variant="danger" onClick={onStop}>
            <Square size={13} /> Stop
          </Button>
        )}
        {retryable && (
          <Button variant="primary" onClick={onRetry}>
            <RotateCcw size={14} /> Retry failed
          </Button>
        )}
        {!running && job.dryRun && (
          <Button onClick={onDetails}>
            <Eye size={14} /> Show test results
          </Button>
        )}
        {!running && <Button onClick={onClose}>Close</Button>}
      </div>
    </Card>
  )
}

// ─────────────────────────── settings ───────────────────────────

function ConfigCard({ st, onChange }: { st: IcxStatus; onChange: (s: IcxStatus) => void }) {
  const [draft, setDraft] = useState<IcxConfig>(st.config)
  const [errors, setErrors] = useState<IcxConfigErrors>({})
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [importing, setImporting] = useState(false)
  useEffect(() => setDraft(st.config), [st.config])
  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(st.config), [draft, st.config])

  const save = async () => {
    setBusy(true)
    setMsg(null)
    setErrors({})
    try {
      onChange(await api<IcxStatus>('/api/icx/config', { method: 'PUT', body: JSON.stringify({ ...draft, autoEnabled: st.config.autoEnabled, autoHour: st.config.autoHour }) }))
      setMsg({ ok: true, text: 'Saved' })
    } catch (e) {
      if (e instanceof ApiError && e.fieldErrors) setErrors(e.fieldErrors as IcxConfigErrors)
      setMsg({ ok: false, text: errText(e) })
    } finally {
      setBusy(false)
    }
  }

  const set = <K extends keyof IcxConfig>(k: K, v: IcxConfig[K]) => setDraft((d) => ({ ...d, [k]: v }))
  const th = 'px-2 py-1.5 text-center text-[11px] font-medium uppercase tracking-wide text-ink-3'
  const cell = (v: string, on: (s: string) => void, cls = '', ph = '') => <input className={clsx(inputClass, 'h-8', cls)} value={v} placeholder={ph} onChange={(e) => on(e.target.value)} />

  return (
    <Card
      title="Settings"
      subtitle="Replaces the “SETTINGS (edit only this part)” block of the Apps Scripts. Stored in the dashboard, not in GitHub."
      action={
        <div className="flex items-center gap-2">
          {msg && <span className={clsx('text-xs', msg.ok ? 'text-good' : 'text-bad')}>{msg.text}</span>}
          <Button onClick={() => setImporting(true)}>
            <FileInput size={14} /> Import from Apps Script
          </Button>
          <Button variant="primary" onClick={save} disabled={!dirty || busy}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save
          </Button>
        </div>
      }
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="ICX API address" hint={errors.baseUrl ?? 'BASE_URL_ in the scripts'}>
          {cell(draft.baseUrl, (v) => set('baseUrl', v), errors.baseUrl ? 'border-bad' : '', 'https://be-xxx.icxglobal.ai')}
        </Field>
        <Field label="Workspace ID" hint={errors.workspaceId ?? 'WORKSPACE_ID_ in the scripts'}>
          {cell(draft.workspaceId, (v) => set('workspaceId', v), clsx('font-mono', errors.workspaceId && 'border-bad'))}
        </Field>
      </div>

      <h4 className="mb-1 mt-5 text-xs font-semibold text-ink">Brands — Daily chat report</h4>
      <p className="mb-2 text-[11px] text-ink-3">Each brand’s ICX bot and the sheet columns for agent-handled and bot-only chats.</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px]">
          <thead>
            <tr className="border-b border-line">
              <th className={th}>Brand</th>
              <th className={th}>ICX bot ID</th>
              <th className={th}>Agent column</th>
              <th className={th}>Bot column</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody>
            {draft.brands.map((b, i) => (
              <tr key={i}>
                <td className="w-28 p-1">
                  {cell(b.name, (v) =>
                    set(
                      'brands',
                      draft.brands.map((x, j) => (j === i ? { ...x, name: v } : x)),
                    ),
                  )}
                </td>
                <td className="p-1">
                  {cell(
                    b.botId,
                    (v) =>
                      set(
                        'brands',
                        draft.brands.map((x, j) => (j === i ? { ...x, botId: v } : x)),
                      ),
                    'font-mono text-xs',
                  )}
                </td>
                <td className="w-24 p-1">
                  {cell(
                    b.agentCol,
                    (v) =>
                      set(
                        'brands',
                        draft.brands.map((x, j) => (j === i ? { ...x, agentCol: v.toUpperCase() } : x)),
                      ),
                    'text-center',
                  )}
                </td>
                <td className="w-24 p-1">
                  {cell(
                    b.botCol,
                    (v) =>
                      set(
                        'brands',
                        draft.brands.map((x, j) => (j === i ? { ...x, botCol: v.toUpperCase() } : x)),
                      ),
                    'text-center',
                  )}
                </td>
                <td className="w-10 p-1 text-center">
                  <button
                    className="text-ink-3 hover:text-bad"
                    aria-label={`Remove ${b.name}`}
                    onClick={() =>
                      set(
                        'brands',
                        draft.brands.filter((_, j) => j !== i),
                      )
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {errors.brands && <p className="mt-1 text-[11px] text-bad">{errors.brands}</p>}
      <Button variant="ghost" className="mt-1" onClick={() => set('brands', [...draft.brands, { name: '', botId: '', agentCol: '', botCol: '' }])}>
        <Plus size={14} /> Add brand
      </Button>

      <div className="mt-5 grid gap-6 lg:grid-cols-2">
        <div>
          <h4 className="mb-1 text-xs font-semibold text-ink">ICX teams — Skill report</h4>
          <p className="mb-2 text-[11px] text-ink-3">
            Each team is read on its own and written only to the sheet chosen here (like the separate Weekly scripts). Inside a sheet, agents are matched by name.
          </p>
          <table className="w-full">
            <thead>
              <tr className="border-b border-line">
                <th className={th}>Team name</th>
                <th className={th}>ICX team ID</th>
                <th className={th}>Writes to</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {draft.teams.map((t, i) => (
                <tr key={i}>
                  <td className="w-32 p-1">
                    {cell(t.name, (v) =>
                      set(
                        'teams',
                        draft.teams.map((x, j) => (j === i ? { ...x, name: v } : x)),
                      ),
                    )}
                  </td>
                  <td className="p-1">
                    {cell(
                      t.id,
                      (v) =>
                        set(
                          'teams',
                          draft.teams.map((x, j) => (j === i ? { ...x, id: v } : x)),
                        ),
                      'font-mono text-xs',
                    )}
                  </td>
                  <td className="w-32 p-1">
                    <select
                      className={clsx(inputClass, 'h-8')}
                      aria-label={`Sheet for ${t.name}`}
                      value={t.sheet}
                      onChange={(e) =>
                        set(
                          'teams',
                          draft.teams.map((x, j) => (j === i ? { ...x, sheet: e.target.value as 'internal' | 'outsource' } : x)),
                        )
                      }
                    >
                      <option value="internal">Internal</option>
                      <option value="outsource">Outsource</option>
                    </select>
                  </td>
                  <td className="w-10 p-1 text-center">
                    <button
                      className="text-ink-3 hover:text-bad"
                      aria-label={`Remove ${t.name}`}
                      onClick={() =>
                        set(
                          'teams',
                          draft.teams.filter((_, j) => j !== i),
                        )
                      }
                    >
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {errors.teams && <p className="mt-1 text-[11px] text-bad">{errors.teams}</p>}
          <Button
            variant="ghost"
            className="mt-1"
            onClick={() => set('teams', [...draft.teams, { name: '', id: '', sheet: draft.teams.some((t) => t.sheet === 'internal') ? 'outsource' : 'internal' }])}
          >
            <Plus size={14} /> Add team
          </Button>
        </div>
        <div>
          <h4 className="mb-1 text-xs font-semibold text-ink">Name aliases</h4>
          <p className="mb-2 text-[11px] text-ink-3">Only when a name in the sheet doesn’t match ICX. Spaces, dots, dashes and the nickname in brackets are matched automatically.</p>
          <table className="w-full">
            <thead>
              <tr className="border-b border-line">
                <th className={th}>Name in sheet (column B)</th>
                <th className={th}>Name in ICX</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {draft.aliases.map((a, i) => (
                <tr key={i}>
                  <td className="p-1">
                    {cell(a.sheetName, (v) =>
                      set(
                        'aliases',
                        draft.aliases.map((x, j) => (j === i ? { ...x, sheetName: v } : x)),
                      ),
                    )}
                  </td>
                  <td className="p-1">
                    {cell(a.icxName, (v) =>
                      set(
                        'aliases',
                        draft.aliases.map((x, j) => (j === i ? { ...x, icxName: v } : x)),
                      ),
                    )}
                  </td>
                  <td className="w-10 p-1 text-center">
                    <button
                      className="text-ink-3 hover:text-bad"
                      aria-label="Remove alias"
                      onClick={() =>
                        set(
                          'aliases',
                          draft.aliases.filter((_, j) => j !== i),
                        )
                      }
                    >
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {errors.aliases && <p className="mt-1 text-[11px] text-bad">{errors.aliases}</p>}
          <Button variant="ghost" className="mt-1" onClick={() => set('aliases', [...draft.aliases, { sheetName: '', icxName: '' }])}>
            <Plus size={14} /> Add alias
          </Button>
        </div>
      </div>

      <div className="mt-5 max-w-md">
        <Field label="How CSAT is written" hint="ICX gives a 1–5 score (Avg. CSAT score)">
          <select className={inputClass} value={draft.csatDisplay} onChange={(e) => set('csatDisplay', e.target.value as CsatDisplay)}>
            {Object.entries(CSAT_DISPLAY_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
      </div>

      {importing && (
        <ImportModal
          base={draft}
          onClose={() => setImporting(false)}
          onApply={(c, kind) => {
            setDraft(c)
            setImporting(false)
            setMsg({ ok: true, text: `${IMPORT_SCRIPT_LABELS[kind].split(' (')[0]} imported — check the values, then Save` })
          }}
        />
      )}
    </Card>
  )
}

function ImportModal({ base, onClose, onApply }: { base: IcxConfig; onClose: () => void; onApply: (c: IcxConfig, kind: ImportScriptKind) => void }) {
  const [kind, setKind] = useState<ImportScriptKind | ''>('')
  const [text, setText] = useState('')
  const result = useMemo(() => (kind && text.trim() ? importFromAppsScript(text, base, kind) : null), [text, base, kind])
  const ready = !!result && !result.problem && result.found.length > 0
  return (
    <Modal
      title="Import from Apps Script"
      description="Choose which script you are pasting, then paste it (the whole script or just its SETTINGS part). Only the settings are read; nothing is run. Do this once for each of the three scripts."
      onClose={onClose}
      width="max-w-2xl"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!ready} onClick={() => result && kind && onApply(result.config, kind)}>
            Use these settings
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Which script is this?" hint="The Skill report choice decides which sheet that script's team is written to.">
          <select className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as ImportScriptKind)}>
            <option value="" disabled>
              Choose a script…
            </option>
            {Object.entries(IMPORT_SCRIPT_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <textarea
          className={clsx(inputClass, 'h-56 font-mono text-xs')}
          value={text}
          disabled={!kind}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            !kind
              ? 'Choose the script above first'
              : kind === 'daily'
                ? "var BASE_URL_ = '…'; var WORKSPACE_ID_ = '…'; var BRANDS_ = [ … ];"
                : "var BASE_URL_ = '…'; var WORKSPACE_ID_ = '…'; var TEAM_IDS_ = [ … ]; var NAME_ALIASES_ = { … };"
          }
        />
        <p className={clsx('text-xs', result?.problem ? 'text-bad' : ready ? 'text-good' : 'text-ink-3')}>
          {!kind ? 'Choose the script first.' : !result ? 'Waiting for text…' : result.problem ? result.problem : `Found: ${result.found.join(', ')}`}
        </p>
      </div>
    </Modal>
  )
}

// ─────────────────────────── history and details ───────────────────────────

function RunHistoryButton({ history, onOpen, onRefresh }: { history: IcxJobView[]; onOpen: (id: string) => void; onRefresh: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        onClick={() => {
          onRefresh()
          setOpen(true)
        }}
      >
        <HistoryIcon size={14} /> Run history
      </Button>
      {open && (
        <Modal title="Run history" description="The last 30 runs, newest first: automatic, manual and test runs. Open one to see every day or week." onClose={() => setOpen(false)} width="max-w-5xl">
          <DataTable
            rows={history}
            rowKey={(r) => r.id}
            dense
            searchable
            searchText={(r) => `${JOB_LABELS[r.kind]} ${r.label} ${r.message ?? ''} ${STATUS_BADGE[r.status].label}`}
            empty="No runs yet"
            columns={[
              { key: 'time', header: 'Time', className: 'w-[15%]', render: (r) => fmtTimestamp(r.createdAt), sortValue: (r) => r.createdAt },
              { key: 'report', header: 'Report', className: 'w-[14%]', render: (r) => JOB_LABELS[r.kind] },
              { key: 'type', header: 'Type', align: 'center', className: 'w-[9%]', render: (r) => (r.trigger === 'auto' ? 'Automatic' : r.dryRun ? 'Test' : 'Manual') },
              { key: 'label', header: 'Range', className: '!whitespace-normal w-[18%]', render: (r) => r.label },
              { key: 'status', header: 'Result', align: 'center', className: 'w-[10%]', render: (r) => <Badge tone={STATUS_BADGE[r.status].tone}>{STATUS_BADGE[r.status].label}</Badge> },
              { key: 'msg', header: 'Details', className: '!whitespace-normal min-w-[200px]', render: (r) => <span className="text-ink-3">{r.message ?? ''}</span> },
              {
                key: 'open',
                header: '',
                align: 'center',
                className: 'w-[6%]',
                render: (r) => (
                  <button className="text-xs font-medium text-accent hover:underline" onClick={() => onOpen(r.id)}>
                    Open
                  </button>
                ),
              },
            ]}
          />
        </Modal>
      )}
    </>
  )
}

function DetailsModal({ job, onClose }: { job: IcxJobView; onClose: () => void }) {
  const preview = job.preview
  const changed = preview?.rows.filter((r) => JSON.stringify(r.current.map(String)) !== JSON.stringify(r.next.map(String))).length ?? 0
  const show = (v: string | number | null, k: number) => {
    if (v === null || v === '') return '—'
    if (typeof v === 'number' && preview && preview.columns[k] === 'CSAT') return v < 1.5 ? `${(v * 100).toFixed(2)}%` : v.toFixed(2)
    return typeof v === 'number' ? v.toLocaleString('en-US') : v
  }
  return (
    <Modal
      title={`${job.dryRun ? 'Test' : 'Run'} — ${JOB_LABELS[job.kind]} · ${job.label}`}
      description={`${job.trigger === 'auto' ? 'Automatic' : 'Manual'} · ${fmtTimestamp(job.createdAt)}${job.message ? ` · ${job.message}` : ''}`}
      onClose={onClose}
      width="max-w-5xl"
    >
      <ul className="mb-4 space-y-1">
        {job.units.map((u) => (
          <li key={u.key} className="flex items-start gap-2 text-[13px]">
            <span className="mt-0.5 shrink-0">{UNIT_ICON[u.state]}</span>
            <span className="w-36 shrink-0 font-medium text-ink">{u.label}</span>
            <span className={clsx('min-w-0 break-words', u.state === 'failed' ? 'text-bad' : u.state === 'warn' ? 'text-warn' : 'text-ink-3')}>{u.text}</span>
          </li>
        ))}
      </ul>
      {preview && (
        <>
          <p className="mb-2 text-xs text-ink-3">
            Nothing was written. {changed} of {preview.rows.length} rows would change (highlighted).
          </p>
          <div className="overflow-x-auto rounded-lg border border-line">
            <table className="w-full text-[12px]">
              <thead className="bg-canvas">
                <tr>
                  <th className="px-2 py-1.5 text-center font-medium text-ink-3">Sheet</th>
                  <th className="px-2 py-1.5 text-center font-medium text-ink-3">{job.kind === 'daily' ? 'Date' : 'Week'}</th>
                  <th className="px-2 py-1.5 text-center font-medium text-ink-3">{job.kind === 'daily' ? 'Brand' : 'Agent'}</th>
                  {preview.columns.map((c) => (
                    <th key={c} className="px-2 py-1.5 text-center font-medium text-ink-3">
                      {c}
                      <span className="block font-normal">now → new</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r, i) => (
                  <tr key={i} className="border-t border-line">
                    <td className="px-2 py-1 text-ink-3">{r.sheet}</td>
                    <td className="px-2 py-1 text-ink-2">{r.where}</td>
                    <td className="px-2 py-1 text-ink">{r.name}</td>
                    {preview.columns.map((_, k) => {
                      const diff = String(r.current[k] ?? '') !== String(r.next[k] ?? '')
                      return (
                        <td key={k} className={clsx('px-2 py-1 text-right tabular whitespace-nowrap', diff && 'bg-warn-soft')}>
                          <span className="text-ink-3">{show(r.current[k], k)}</span> → <span className="font-medium text-ink">{show(r.next[k], k)}</span>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Modal>
  )
}
