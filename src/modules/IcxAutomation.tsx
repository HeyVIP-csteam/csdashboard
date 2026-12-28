import { useCallback, useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import {
  CalendarClock,
  ChevronDown,
  ChevronRight,
  CircleMinus,
  CircleX,
  Clock,
  Download,
  Hand,
  MessagesSquare,
  Sheet,
  SlidersHorizontal,
  Users,
  CalendarDays,
  CalendarRange,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Eye,
  EyeOff,
  FileInput,
  History as HistoryIcon,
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
  MONTH_ABBR,
  MONTH_FULL,
  nextAutoRun,
  taipeiNow,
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
import { Link } from 'react-router-dom'
import { api, ApiError, post } from '../lib/api'
import { fmtTimestamp } from '../lib/format'
import { DataTable } from '../components/ui/DataTable'
import { Modal } from '../components/ui/Modal'
import { Badge, Button, Card, EmptyState, Field, PageHeader, Segmented, inputClass } from '../components/ui/primitives'

const STATUS_BADGE: Record<IcxJobStatus, { label: string; tone: 'neutral' | 'accent' | 'good' | 'warn' | 'bad' }> = {
  running: { label: 'Running', tone: 'accent' },
  done: { label: 'Success', tone: 'good' },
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
  const y = new Date(Date.UTC(+p.slice(0, 4), +p.slice(5, 7) - 1, +p.slice(8, 10) - 1)).toISOString().slice(0, 10)
  return { month: p.slice(0, 7), today: p, yesterday: y }
}
const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')

// ─────────────────────────── page ───────────────────────────

const RUN_STATUS: Record<IcxJobStatus, { label: string; tone: 'neutral' | 'accent' | 'good' | 'warn' | 'bad'; icon: React.ReactNode }> = {
  running: { label: 'Running', tone: 'accent', icon: <Loader2 size={12} className="animate-spin" /> },
  done: { label: 'Success', tone: 'good', icon: <CircleCheck size={12} /> },
  partial: { label: 'Needs retry', tone: 'warn', icon: <TriangleAlert size={12} /> },
  failed: { label: 'Failed', tone: 'bad', icon: <CircleX size={12} /> },
  cancelled: { label: 'Stopped', tone: 'neutral', icon: <CircleMinus size={12} /> },
}
const STATUS_ICON: Record<IcxJobStatus, React.ReactNode> = {
  running: <Loader2 size={16} className="animate-spin text-accent" />,
  done: <CircleCheck size={16} className="text-good" />,
  partial: <TriangleAlert size={16} className="text-warn" />,
  failed: <CircleX size={16} className="text-bad" />,
  cancelled: <CircleMinus size={16} className="text-ink-3" />,
}

const KIND_META: Record<IcxJobKind, { icon: React.ReactNode; desc: string }> = {
  daily: { icon: <MessagesSquare size={18} />, desc: 'Agent-handled and bot-only chats per brand, per day' },
  skill: { icon: <Users size={18} />, desc: 'Weekly Total Chat, FRT, MRT, AHT and CSAT per agent' },
}

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const fmtDay = (t: { y: number; m: number; d: number }) => `${WD[new Date(Date.UTC(t.y, t.m - 1, t.d)).getUTCDay()]} ${t.d} ${MONTH_ABBR[t.m - 1]}`
const fmtStarted = (iso: string) => {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso))
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? ''
  return `${g('day')} ${g('month')}, ${g('hour')}:${g('minute')}`
}
const fmtDuration = (j: IcxJobView) => {
  if (!j.finishedAt) return '—'
  const s = Math.max(1, Math.round((Date.parse(j.finishedAt) - Date.parse(j.createdAt)) / 1000))
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} m ${String(s % 60).padStart(2, '0')} s`
}
const triggerOf = (j: IcxJobView) => (j.trigger === 'auto' ? 'Automatic' : j.dryRun ? 'Test' : 'Manual')

function TriggerBadge({ job }: { job: IcxJobView }) {
  const t = triggerOf(job)
  return (
    <Badge tone={t === 'Test' ? 'accent' : 'neutral'} icon={t === 'Automatic' ? <Clock size={12} /> : t === 'Test' ? <Eye size={12} /> : <Hand size={12} />}>
      {t}
    </Badge>
  )
}

function Switch({ on, onChange, busy, label }: { on: boolean; onChange: (v: boolean) => void; busy?: boolean; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={busy}
      onClick={() => onChange(!on)}
      className={clsx('relative h-5 w-[34px] shrink-0 rounded-full transition-colors disabled:opacity-60', on ? 'bg-good' : 'bg-line-strong')}
    >
      <span className={clsx('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-all', on ? 'left-4' : 'left-0.5')} />
    </button>
  )
}

/** Sheets the next run of a report writes to, from Data Sources (by year and, for the Skill report, by the team's sheet). */
function writesTo(st: IcxStatus, kind: IcxJobKind, year: number): { names: string[]; missing: string[] } {
  if (kind === 'daily') {
    const names = st.targets.filter((t) => t.kind === 'chat_report' && t.year === year).map((t) => t.name)
    return { names, missing: names.length ? [] : [`${year} Daily chat report`] }
  }
  const sheets = st.targets.filter((t) => t.kind === 'skill_report' && t.year === year)
  // the weekly sheets the team keeps (any year); a Daily Skill report (2027 layout) covers every team in one sheet
  const groups = [...new Set(st.targets.filter((t) => t.kind === 'skill_report' && t.layout !== 'daily').map((t) => t.team))]
  const missing = sheets.some((s) => s.team === 'all' || s.layout === 'daily')
    ? []
    : groups.filter((g) => !sheets.some((s) => s.team === g)).map((g) => `${year} ${g === 'internal' ? 'Internal' : 'Outsource'} Skill report`)
  return { names: sheets.map((s) => s.name), missing }
}

/** The year's Skill report is the 2027 Daily Skill layout (one row per agent per day). */
const dailySkill = (st: IcxStatus, year: number) => st.targets.some((t) => t.kind === 'skill_report' && t.year === year && t.layout === 'daily')

export function IcxAutomationPage() {
  const [st, setSt] = useState<IcxStatus | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [job, setJob] = useState<IcxJobView | null>(null)
  const [sel, setSel] = useState<IcxJobKind>('daily')
  const [dialog, setDialog] = useState<{ kind: IcxJobKind; mode: 'date' | 'month'; dryRun: boolean } | null>(null)
  const [details, setDetails] = useState<IcxJobView | null>(null)
  const [pop, setPop] = useState<'settings' | 'login' | 'schedule' | 'all' | null>(null)
  const [runError, setRunError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    try {
      const s = await api<IcxStatus>('/api/icx')
      setSt(s)
      setLoadError(null)
      if (s.active) {
        setJob((j) => (j && j.id === s.active!.id ? j : s.active))
        setRunError(null)
      }
    } catch (e) {
      setLoadError(errText(e))
    }
  }, [])
  useEffect(() => {
    void load()
    const t = setInterval(() => void load(), 30_000) // automatic runs started by the scheduler show up by themselves
    return () => clearInterval(t)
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
          if (now === before && status === 'running') {
            // Nothing changed: another request holds the step, or every week left is paused until ICX has had a rest.
            const next = Math.min(...cur.units.filter((u) => u.retryAt).map((u) => Date.parse(u.retryAt!)))
            const paused = cur.units.every((u) => u.state !== 'running') && Number.isFinite(next)
            await new Promise((r) => setTimeout(r, paused ? Math.min(60_000, Math.max(3000, next - Date.now())) : 3000))
          }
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
      if (e instanceof ApiError && e.status === 409) {
        setDialog(null)
        void load() // shows the run that is in progress; it can be followed or stopped there
      } else setRunError(errText(e))
      throw e
    }
  }
  const stop = async () => {
    if (!job) return
    await post(`/api/icx/jobs/${job.id}/cancel`)
    setJob({ ...job, status: 'cancelled' })
    void load()
  }
  const openDetails = async (id: string) => setDetails((await api<{ job: IcxJobView }>(`/api/icx/jobs/${id}`)).job)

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

  const cfg = st.config
  const isOn = (k: IcxJobKind) => cfg.autoEnabled && (k === 'daily' ? cfg.autoDaily : cfg.autoSkill)
  const busy = !!job && job.status === 'running'
  const canRun = !!st.login && !missingForJob(cfg, sel).length
  const runsOf = (k: IcxJobKind) => st.history.filter((h) => h.kind === k)
  const lastOf = (k: IcxJobKind) => runsOf(k).find((h) => h.status !== 'running')
  const now = taipeiNow()
  const yd = new Date(Date.UTC(now.y, now.m - 1, now.d - 1))
  const skillDaily = dailySkill(st, now.h >= cfg.autoHour ? now.y : yd.getUTCFullYear()) || dailySkill(st, now.y)
  const dailyRows = sel === 'skill' && skillDaily
  const next = nextAutoRun(cfg, dailyRows ? 'daily' : sel, now, st.lastAutoDate)
  const nextYear = next?.year ?? now.y
  const weekEnds = (t?: { d: number; m: number; y: number }) => !!t && (t.d === 7 || t.d === 14 || t.d === 21 || t.d === new Date(Date.UTC(t.y, t.m, 0)).getUTCDate())
  const targets = writesTo(st, sel, nextYear)

  const toggle = async (k: IcxJobKind, on: boolean) => {
    setSaving(true)
    try {
      const body = { ...cfg, ...(k === 'daily' ? { autoDaily: on } : { autoSkill: on }), ...(on ? { autoEnabled: true } : {}) }
      setSt(await api<IcxStatus>('/api/icx/config', { method: 'PUT', body: JSON.stringify(body) }))
    } catch (e) {
      setRunError(errText(e))
    } finally {
      setSaving(false)
    }
  }

  const cronOk = !!st.lastCronAt && Date.now() - Date.parse(st.lastCronAt) < 2.5 * 3600_000
  const yearSheets = { daily: writesTo(st, 'daily', now.y), skill: writesTo(st, 'skill', now.y) }
  const sheetCount = st.targets.filter((t) => t.year === now.y).length
  const sheetsOk = !yearSheets.daily.missing.length && !yearSheets.skill.missing.length

  const meta: [string, React.ReactNode, React.ReactNode][] = [
    [
      'Schedule',
      <CalendarClock size={13} />,
      isOn(sel) ? (
        sel === 'daily' ? (
          `Every day at ${hourLabel(cfg.autoHour)} · the day before`
        ) : dailyRows ? (
          <>
            Every day at {hourLabel(cfg.autoHour)} · the day before
            <span className="block font-normal text-ink-3">Week check: 8th, 15th, 22nd, 1st</span>
          </>
        ) : (
          `Weekly at ${hourLabel(cfg.autoHour)} · 8th, 15th, 22nd, 1st`
        )
      ) : (
        'Off'
      ),
    ],
    [
      'Reads from ICX',
      <Download size={13} />,
      sel === 'daily'
        ? cfg.brands.length
          ? `${cfg.brands.length} brands · ${cfg.brands.map((b) => b.name).join(', ')}`
          : 'No brands yet'
        : cfg.teams.length
          ? `${cfg.teams.map((t) => t.name).join(', ')} · matched by agent name${dailyRows ? ' · same person in two teams added together' : ''}`
          : 'No teams yet',
    ],
    [
      `Writes to${next ? ` (${nextYear})` : ''}`,
      <Sheet size={13} />,
      <>
        {targets.names.map((n) => (
          <span key={n} className="block">
            {n}
          </span>
        ))}
        {targets.missing.map((n) => (
          <span key={n} className="block text-bad">
            {n} not connected
          </span>
        ))}
      </>,
    ],
    [
      'Next run',
      <Clock size={13} />,
      next ? (
        <>
          {next.soon ? 'Today, at the next check' : `${fmtDay(next.day)}, ${hourLabel(cfg.autoHour)}`}
          <span className="block font-normal text-ink-3">
            {next.date
              ? `writes ${next.date.d} ${MONTH_ABBR[next.date.m - 1]}${dailyRows && weekEnds(next.date) ? ' + checks that week' : ''}`
              : next.week
                ? `writes ${MONTH_ABBR[next.week.m - 1]} Week ${next.week.w}`
                : ''}
          </span>
        </>
      ) : (
        '—'
      ),
    ],
  ]

  const runs = runsOf(sel)

  return (
    <>
      <PageHeader
        actions={
          <Button onClick={() => setPop('settings')}>
            <SlidersHorizontal size={14} /> Settings
          </Button>
        }
      />
      <div className="grid items-start gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <div className="grid min-w-0 grid-cols-1 gap-4">
          <Card title="Automations">
            <div className="-mx-1 space-y-1">
              {(['daily', 'skill'] as IcxJobKind[]).map((k) => {
                const last = lastOf(k)
                const running = busy && job!.kind === k
                return (
                  <button
                    key={k}
                    onClick={() => setSel(k)}
                    className={clsx('flex w-full items-center gap-3 rounded-lg px-2.5 py-2.5 text-left transition-colors', sel === k ? 'bg-accent-soft' : 'hover:bg-canvas')}
                  >
                    <span className={sel === k ? 'text-accent' : 'text-ink-3'}>{KIND_META[k].icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className={clsx('block text-[13px] font-semibold', sel === k ? 'text-accent' : 'text-ink')}>{JOB_LABELS[k]}</span>
                      <span className="block text-[11.5px] text-ink-3">
                        {isOn(k) ? `${k === 'daily' || skillDaily ? 'Daily' : 'Weekly'} · ${hourLabel(cfg.autoHour)}${k === 'skill' && skillDaily ? ' · week checks' : ''}` : 'Automatic run off'}
                      </span>
                    </span>
                    {running ? STATUS_ICON.running : last ? STATUS_ICON[last.status] : <CircleDashed size={16} className="text-ink-3" />}
                  </button>
                )
              })}
            </div>
          </Card>
          <Card title="Connections">
            <div className="divide-y divide-dashed divide-line">
              <ConnRow
                ok={!!st.login && st.hasKey}
                warn={!st.hasKey}
                title="ICX account"
                text={!st.hasKey ? 'ICX_KEY secret missing in Cloudflare' : st.login ? st.login.email : 'Not added yet'}
                action={
                  <Button className="!px-2.5 !py-1 !text-xs" onClick={() => setPop('login')}>
                    {st.login ? 'Manage' : 'Add'}
                  </Button>
                }
              />
              <ConnRow
                ok={sheetsOk}
                warn={!sheetsOk}
                title="Google Sheets"
                text={sheetsOk ? `${sheetCount} sheets for ${now.y}` : [...yearSheets.daily.missing, ...yearSheets.skill.missing].join(', ') + ' missing'}
                action={
                  <Link to="/sources" className="rounded-lg px-2.5 py-1 text-xs font-medium text-ink-2 hover:bg-canvas hover:text-ink">
                    Data Sources
                  </Link>
                }
              />
              <ConnRow
                ok={cronOk}
                warn={!cronOk}
                title="Scheduler"
                text={cronOk ? `Cron Worker · last check ${fmtStarted(st.lastCronAt!).split(', ')[1]}` : st.hasCron ? 'Waiting for the first check' : 'Cron Worker not set up'}
                action={
                  <Button className="!px-2.5 !py-1 !text-xs" onClick={() => setPop('schedule')}>
                    Schedule
                  </Button>
                }
              />
            </div>
          </Card>
        </div>

        <div className="grid min-w-0 grid-cols-1 gap-4">
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-accent-soft text-accent">{KIND_META[sel].icon}</span>
                <div>
                  <h2 className="text-base font-semibold text-ink">{JOB_LABELS[sel]}</h2>
                  <p className="text-[13px] text-ink-3">
                    {dailyRows ? 'One row per agent per day (Total Chat, FRT, MRT, AHT, CSAT); each finished week is checked again before it is complete' : KIND_META[sel].desc}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="mr-1 flex items-center gap-2 text-[13px] text-ink-2">
                  Automatic <Switch on={isOn(sel)} busy={saving} label={`Automatic run of ${JOB_LABELS[sel]}`} onChange={(v) => void toggle(sel, v)} />
                </span>
                <Button disabled={busy || !canRun} onClick={() => setDialog({ kind: sel, mode: sel === 'daily' || dailyRows ? 'date' : 'month', dryRun: true })}>
                  <Eye size={14} /> Test run
                </Button>
                <RunMenu
                  kind={sel}
                  dailyRows={dailyRows}
                  disabled={busy || !canRun}
                  onQuick={() =>
                    start(
                      sel === 'daily' ? { kind: 'daily', mode: 'yesterday' } : dailyRows ? { kind: 'skill', mode: 'date', date: thisMonth().yesterday } : { kind: 'skill', month: thisMonth().month },
                    ).catch(() => undefined)
                  }
                  onPick={(mode, dryRun) => setDialog({ kind: sel, mode, dryRun })}
                />
              </div>
            </div>
            <div className="mt-4 grid overflow-hidden rounded-[10px] border border-line sm:grid-cols-2 xl:grid-cols-4">
              {meta.map(([label, icon, value], i) => (
                <div
                  key={label}
                  className={clsx(
                    'px-3.5 py-3',
                    i > 0 && 'border-t border-line sm:border-t-0',
                    i % 2 === 1 && 'sm:border-l',
                    i >= 2 && 'sm:border-t xl:border-t-0',
                    i === 2 && 'xl:border-l',
                    i > 0 && 'xl:border-l',
                  )}
                >
                  <div className="flex items-center gap-1.5 text-[11.5px] text-ink-3">
                    {icon}
                    {label}
                  </div>
                  <div className="mt-1 text-[12.5px] font-semibold text-ink">{value}</div>
                </div>
              ))}
            </div>
            {!canRun && (
              <p className="mt-3 text-xs text-warn">
                {!st.login ? 'Add the ICX login (Connections → ICX account) before running.' : `Fill in ${missingForJob(cfg, sel).join(', ')} in Settings before running.`}
              </p>
            )}
          </Card>

          {job && (job.kind === sel || job.status === 'running') && (
            <RunPanel
              job={job}
              onStop={stop}
              onClose={() => setJob(null)}
              onRetry={() => start({ kind: job.kind, retryOf: job.id }).catch(() => undefined)}
              onDetails={() => void openDetails(job.id)}
            />
          )}
          {runError && (
            <div className="flex items-start gap-2 rounded-lg border border-bad/30 bg-bad-soft px-3 py-2 text-[13px] text-bad">
              <CircleAlert size={15} className="mt-0.5 shrink-0" /> {runError}
            </div>
          )}

          {dailyRows && <WeeksCard st={st} />}

          <Card
            title="Runs"
            subtitle="The latest 10 runs · click a run to see each day or week"
            action={
              <div className="flex items-center gap-3">
                <Button className="!px-2.5 !py-1 !text-xs" onClick={() => setPop('all')}>
                  <HistoryIcon size={13} /> All runs history
                </Button>
              </div>
            }
          >
            <RunsTable runs={runs.slice(0, 10)} onOpen={openDetails} empty={`No ${JOB_LABELS[sel]} runs yet`} />
            {runs.length > 10 && (
              <div className="mt-3 flex items-center justify-between text-xs text-ink-3">
                <span>Showing the latest 10 of {runs.length} runs</span>
                <button className="font-medium text-accent hover:underline" onClick={() => setPop('all')}>
                  Open all runs history
                </button>
              </div>
            )}
          </Card>
        </div>
      </div>

      {dialog && <RunDialog {...dialog} dailyRows={dialog.kind === 'skill' && dailyRows} onClose={() => setDialog(null)} onStart={start} />}
      {details && <DetailsModal job={details} onClose={() => setDetails(null)} />}
      {pop === 'settings' && <SettingsModal st={st} onChange={setSt} onClose={() => setPop(null)} />}
      {pop === 'login' && (
        <Modal title="ICX account" description="The account the dashboard signs in with. The password is encrypted and can't be viewed again — only replaced." onClose={() => setPop(null)}>
          <LoginPanel st={st} onChange={setSt} />
        </Modal>
      )}
      {pop === 'schedule' && <ScheduleModal st={st} onChange={setSt} onClose={() => setPop(null)} />}
      {pop === 'all' && (
        <Modal title="All runs history" description="Both reports, newest first: automatic, manual and test runs (last 80)." onClose={() => setPop(null)} width="max-w-5xl">
          <RunsTable runs={st.history} onOpen={openDetails} showReport searchable empty="No runs yet" />
        </Modal>
      )}
    </>
  )
}

/**
 * Daily Skill report: this month's weeks. A week is complete only after its weekly check read every
 * day again; each bar is a day (green = written, amber = could not be read, grey = not yet).
 */
function WeeksCard({ st }: { st: IcxStatus }) {
  const now = taipeiNow()
  // In the first week of a month the previous month's last week is still the one being checked.
  const ref = now.d <= 7 ? new Date(Date.UTC(now.y, now.m - 1, 0)) : new Date(Date.UTC(now.y, now.m - 1, now.d))
  const y = ref.getUTCFullYear()
  const m = ref.getUTCMonth() + 1
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const todayNum = now.y * 10000 + now.m * 100 + now.d
  const units = st.history.filter((h) => h.kind === 'skill' && !h.dryRun).flatMap((h) => h.units.map((u) => ({ ...u, at: h.createdAt })))
  const dayState = (d: number) => {
    const date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    const us = units.filter((u) => u.key === `d:${date}` || u.key === `c:${date}`).sort((a, b) => b.at.localeCompare(a.at))
    if (us.some((u) => u.state === 'ok' || u.state === 'warn')) return 'ok'
    if (us.some((u) => u.state === 'failed')) return 'bad'
    return 'none'
  }
  const weeks = [
    [1, 7],
    [8, 14],
    [15, 21],
    [22, last],
  ].map(([a, b], i) => {
    const w = units.filter((u) => u.key === `w:${y}-${m}-${i + 1}`).sort((x, z) => z.at.localeCompare(x.at))[0]
    const days = Array.from({ length: b - a + 1 }, (_, k) => dayState(a + k))
    const started = y * 10000 + m * 100 + a < todayNum
    const ended = y * 10000 + m * 100 + b < todayNum
    const status = w && (w.state === 'ok' || w.state === 'warn') ? 'complete' : w?.state === 'failed' ? 'open' : !started ? 'not' : ended ? 'check' : 'progress'
    return { i: i + 1, a, b, days, status, text: w?.text }
  })
  const badge: Record<string, [string, 'good' | 'accent' | 'warn' | 'bad' | 'neutral']> = {
    complete: ['Complete', 'good'],
    open: ['Not complete', 'bad'],
    check: ['Check waiting', 'warn'],
    progress: ['In progress', 'accent'],
    not: ['Not started', 'neutral'],
  }
  return (
    <Card title={`${MONTH_FULL[m - 1]} ${y} · weeks`} subtitle="A week is complete only after every day was checked against ICX again">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {weeks.map((w) => (
          <div key={w.i} className={clsx('rounded-[10px] border border-line px-3.5 py-3', w.status === 'progress' && 'ring-2 ring-accent-soft')}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-ink">Week {w.i}</span>
              <Badge tone={badge[w.status][1]}>{badge[w.status][0]}</Badge>
            </div>
            <div className="mt-0.5 text-xs text-ink-3">
              {w.a}–{w.b} {MONTH_ABBR[m - 1]}
            </div>
            <div className="mt-2.5 flex gap-[3px]">
              {w.days.map((d, k) => (
                <i key={k} title={`${w.a + k} ${MONTH_ABBR[m - 1]}`} className={clsx('block h-2 flex-1 rounded-sm', d === 'ok' ? 'bg-good' : d === 'bad' ? 'bg-warn' : 'bg-line')} />
              ))}
            </div>
            <div className="mt-2 text-xs text-ink-3">
              {w.status === 'complete' || w.status === 'open'
                ? w.text
                : w.status === 'not'
                  ? `Check on ${w.b === last ? `1 ${MONTH_ABBR[m % 12]}` : `${w.b + 1} ${MONTH_ABBR[m - 1]}`}`
                  : `${w.days.filter((d) => d === 'ok').length} / ${w.days.length} days written`}
            </div>
          </div>
        ))}
      </div>
    </Card>
  )
}

function ConnRow({ ok, warn, title, text, action }: { ok: boolean; warn?: boolean; title: string; text: string; action: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2.5 py-2.5 first:pt-0 last:pb-0">
      {ok ? <CircleCheck size={16} className="shrink-0 text-good" /> : warn ? <TriangleAlert size={16} className="shrink-0 text-warn" /> : <CircleDashed size={16} className="shrink-0 text-ink-3" />}
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-semibold text-ink">{title}</div>
        <div className={clsx('break-words text-xs', ok ? 'text-ink-3' : 'text-warn')}>{text}</div>
      </div>
      {action}
    </div>
  )
}

function RunMenu({
  kind,
  dailyRows,
  disabled,
  onQuick,
  onPick,
}: {
  kind: IcxJobKind
  dailyRows: boolean
  disabled: boolean
  onQuick: () => void
  onPick: (mode: 'date' | 'month', dryRun: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [open])
  const y = taipeiNow()
  const yd = new Date(Date.UTC(y.y, y.m - 1, y.d - 1))
  const item = 'flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] text-ink hover:bg-canvas'
  return (
    <div className="relative">
      <Button
        variant="primary"
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation()
          setOpen((o) => !o)
        }}
      >
        <Play size={14} /> Run <ChevronDown size={14} />
      </Button>
      {open && (
        <div className="absolute right-0 top-[calc(100%+4px)] z-30 w-56 rounded-xl border border-line bg-surface p-1 shadow-pop">
          {kind === 'daily' || dailyRows ? (
            <>
              <button className={item} onClick={onQuick}>
                <Play size={14} className="text-ink-3" /> Yesterday ({yd.getUTCDate()} {MONTH_ABBR[yd.getUTCMonth()]})
              </button>
              <button className={item} onClick={() => onPick('date', false)}>
                <CalendarDays size={14} className="text-ink-3" /> A date…
              </button>
              <button className={item} onClick={() => onPick('month', false)}>
                <CalendarRange size={14} className="text-ink-3" /> {dailyRows ? 'A month (with week checks)…' : 'A whole month…'}
              </button>
            </>
          ) : (
            <>
              <button className={item} onClick={onQuick}>
                <Play size={14} className="text-ink-3" /> This month
              </button>
              <button className={item} onClick={() => onPick('month', false)}>
                <CalendarRange size={14} className="text-ink-3" /> A month…
              </button>
            </>
          )}
          <div className="my-1 border-t border-line" />
          <button className={item} onClick={() => onPick(kind === 'daily' || dailyRows ? 'date' : 'month', true)}>
            <Eye size={14} className="text-ink-3" /> Test (no write)…
          </button>
        </div>
      )}
    </div>
  )
}

function RunsTable({ runs, onOpen, showReport, searchable, empty }: { runs: IcxJobView[]; onOpen: (id: string) => void; showReport?: boolean; searchable?: boolean; empty: string }) {
  return (
    <DataTable
      rows={runs}
      rowKey={(r) => r.id}
      searchable={searchable}
      searchText={(r) => `${JOB_LABELS[r.kind]} ${r.label} ${r.message ?? ''} ${RUN_STATUS[r.status].label} ${triggerOf(r)}`}
      empty={empty}
      columns={[
        {
          key: 'status',
          header: 'Status',
          className: 'w-[130px]',
          render: (r) => (
            <Badge tone={RUN_STATUS[r.status].tone} icon={RUN_STATUS[r.status].icon}>
              {RUN_STATUS[r.status].label}
            </Badge>
          ),
        },
        {
          key: 'run',
          header: 'Run',
          className: '!whitespace-normal',
          render: (r) => (
            <button className="text-left" onClick={() => onOpen(r.id)}>
              <span className="block font-semibold text-ink hover:text-accent">{r.label}</span>
              <span className="block text-xs text-ink-3">{r.message ?? (r.status === 'running' ? 'Running…' : '')}</span>
            </button>
          ),
        },
        ...(showReport ? [{ key: 'report', header: 'Report', render: (r: IcxJobView) => <span className="text-ink-2">{JOB_LABELS[r.kind]}</span> }] : []),
        { key: 'trigger', header: 'Trigger', align: 'center' as const, render: (r) => <TriggerBadge job={r} /> },
        { key: 'started', header: 'Started', align: 'right' as const, render: (r) => <span className="tabular text-ink-2">{fmtStarted(r.createdAt)}</span>, sortValue: (r) => r.createdAt },
        { key: 'dur', header: 'Duration', align: 'right' as const, render: (r) => <span className="tabular text-ink-2">{fmtDuration(r)}</span> },
        {
          key: 'open',
          header: '',
          align: 'right' as const,
          className: 'w-8',
          render: (r) => (
            <button className="text-ink-3 hover:text-accent" aria-label="Open run" onClick={() => onOpen(r.id)}>
              <ChevronRight size={16} />
            </button>
          ),
        },
      ]}
    />
  )
}

// ─────────────────────────── login ───────────────────────────

function LoginPanel({ st, onChange }: { st: IcxStatus; onChange: (s: IcxStatus) => void }) {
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
    <div>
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
    </div>
  )
}

// ─────────────────────────── schedule ───────────────────────────

function ScheduleModal({ st, onChange, onClose }: { st: IcxStatus; onChange: (s: IcxStatus) => void; onClose: () => void }) {
  const c = st.config
  const [draft, setDraft] = useState({ autoEnabled: c.autoEnabled, autoHour: c.autoHour, autoDaily: c.autoDaily, autoSkill: c.autoSkill })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const dirty = JSON.stringify(draft) !== JSON.stringify({ autoEnabled: c.autoEnabled, autoHour: c.autoHour, autoDaily: c.autoDaily, autoSkill: c.autoSkill })
  const cronOk = !!st.lastCronAt && Date.now() - Date.parse(st.lastCronAt) < 2.5 * 3600_000

  const save = async () => {
    setBusy(true)
    setErr(null)
    try {
      onChange(await api<IcxStatus>('/api/icx/config', { method: 'PUT', body: JSON.stringify({ ...c, ...draft }) }))
      onClose()
    } catch (e) {
      setErr(errText(e))
      setBusy(false)
    }
  }
  const Row = ({ title, note, children }: { title: string; note: string; children: React.ReactNode }) => (
    <div className="flex items-center justify-between gap-4 border-b border-line py-3.5 last:border-0">
      <div>
        <div className="text-[13px] font-medium text-ink">{title}</div>
        <div className="mt-0.5 text-xs text-ink-3">{note}</div>
      </div>
      {children}
    </div>
  )

  return (
    <Modal
      title="Schedule"
      description="When the reports run by themselves. Taipei time (GMT+8)."
      onClose={onClose}
      footer={
        <>
          {err && <span className="mr-auto self-center text-xs text-bad">{err}</span>}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} disabled={!dirty || busy}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save
          </Button>
        </>
      }
    >
      <Row title="Automatic run" note="Master switch for both reports">
        <Switch on={draft.autoEnabled} label="Automatic run" onChange={(v) => setDraft((d) => ({ ...d, autoEnabled: v }))} />
      </Row>
      <Row title="Time" note="Every day at this hour">
        <select className={clsx(inputClass, 'w-28')} value={draft.autoHour} onChange={(e) => setDraft((d) => ({ ...d, autoHour: Number(e.target.value) }))}>
          {Array.from({ length: 24 }, (_, h) => (
            <option key={h} value={h}>
              {hourLabel(h)}
            </option>
          ))}
        </select>
      </Row>
      <Row title="Daily chat report" note="The day before — the 1st’s numbers on the 2nd, and so on">
        <Switch on={draft.autoDaily} label="Daily chat report" onChange={(v) => setDraft((d) => ({ ...d, autoDaily: v }))} />
      </Row>
      <Row title="Skill report" note="When a week ends — Week 1 on the 8th, Week 2 on the 15th, Week 3 on the 22nd, Week 4 on the 1st">
        <Switch on={draft.autoSkill} label="Skill report" onChange={(v) => setDraft((d) => ({ ...d, autoSkill: v }))} />
      </Row>
      <div className="mt-3 space-y-1.5 rounded-lg bg-canvas px-3 py-2.5 text-xs text-ink-3">
        <p>A missed run, or one waiting for a sheet to be connected, is filled in next time (up to 31 days and 8 weeks). A report that was switched off is not caught up.</p>
        <p className="flex items-center gap-1.5">
          {cronOk ? <CircleCheck size={13} className="text-good" /> : <CircleDashed size={13} />}
          {cronOk
            ? `Cron Worker connected · last check ${fmtTimestamp(st.lastCronAt)}`
            : st.hasCron
              ? 'Waiting for the first check from the Cron Worker'
              : 'Cron Worker not set up yet — the automatic run needs it'}
        </p>
      </div>
    </Modal>
  )
}

// ─────────────────────────── job cards ───────────────────────────

function RunDialog({
  kind,
  mode: initialMode,
  dryRun: initialDry,
  dailyRows = false,
  onClose,
  onStart,
}: {
  kind: IcxJobKind
  mode: 'date' | 'month'
  dailyRows?: boolean
  dryRun: boolean
  onClose: () => void
  onStart: (b: Record<string, unknown>) => Promise<void>
}) {
  const { month, yesterday } = thisMonth()
  const [mode, setMode] = useState<'date' | 'month'>(kind === 'skill' && !dailyRows ? 'month' : initialMode)
  const byDay = kind === 'daily' || dailyRows
  const [date, setDate] = useState(yesterday)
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
      await onStart(byDay ? { kind, mode, date, month: m, dryRun } : { kind, month: m, skillTarget: target, force, dryRun })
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
        {byDay && (
          <Segmented
            value={mode}
            onChange={setMode}
            options={[
              { value: 'date', label: 'One date' },
              { value: 'month', label: dailyRows ? 'Whole month + week checks' : 'Whole month' },
            ]}
          />
        )}
        {byDay && mode === 'date' ? (
          <Field label="Date">
            <input type="date" className={inputClass} value={date} max={yesterday} onChange={(e) => setDate(e.target.value)} />
          </Field>
        ) : (
          <Field
            label="Month"
            hint={
              kind === 'daily'
                ? 'The current month runs up to yesterday — today isn’t finished yet. Days run one at a time.'
                : dailyRows
                  ? 'Every finished day is read again and corrected; each finished week (1-7 / 8-14 / 15-21 / 22-end) is then completed. Today isn’t included.'
                  : 'Weeks: 1-7 / 8-14 / 15-21 / 22-end. Weeks not started yet are skipped.'
            }
          >
            <input type="month" className={inputClass} value={m} max={month} onChange={(e) => setM(e.target.value)} />
          </Field>
        )}
        {kind === 'skill' && !dailyRows && (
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

function SettingsModal({ st, onChange, onClose }: { st: IcxStatus; onChange: (s: IcxStatus) => void; onClose: () => void }) {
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
      onChange(
        await api<IcxStatus>('/api/icx/config', {
          method: 'PUT',
          body: JSON.stringify({ ...draft, autoEnabled: st.config.autoEnabled, autoHour: st.config.autoHour, autoDaily: st.config.autoDaily, autoSkill: st.config.autoSkill }),
        }),
      )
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
    <Modal
      title="Settings"
      description="ICX address, brands, teams and name aliases — replaces the “SETTINGS (edit only this part)” block of the Apps Scripts. Stored in the dashboard, not in GitHub."
      onClose={onClose}
      width="max-w-4xl"
      footer={
        <>
          {msg && <span className={clsx('mr-auto self-center text-xs', msg.ok ? 'text-good' : 'text-bad')}>{msg.text}</span>}
          <Button onClick={() => setImporting(true)}>
            <FileInput size={14} /> Import from Apps Script
          </Button>
          <Button variant="primary" onClick={save} disabled={!dirty || busy}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save
          </Button>
        </>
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
            Every team listed here is read (one at a time). Each Skill report then fills the agents in its own list (column B), matched by name — whichever ICX team they are in.
          </p>
          <table className="w-full">
            <thead>
              <tr className="border-b border-line">
                <th className={th}>Team name</th>
                <th className={th}>ICX team ID</th>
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
    </Modal>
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

function DetailsModal({ job, onClose }: { job: IcxJobView; onClose: () => void }) {
  const preview = job.preview
  const changed = preview?.rows.filter((r) => JSON.stringify(r.current.map(String)) !== JSON.stringify(r.next.map(String))).length ?? 0
  const show = (v: string | number | null, k: number) => {
    if (v === null || v === '') return '—'
    if (typeof v === 'number' && preview && preview.columns[k] === 'CSAT') return v < 1.5 ? `${(v * 100).toFixed(2)}%` : v.toFixed(2)
    if (typeof v === 'number' && preview && ['FRT', 'MRT', 'AHT'].includes(preview.columns[k])) return `${Math.floor(v / 60)}m ${Math.round(v % 60)}s`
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
      {!!job.changes?.length && (
        <div className="mb-4">
          <p className="mb-2 text-xs text-ink-3">Changes written · old → new{(job.changeCount ?? 0) > job.changes.length ? ` (first ${job.changes.length} of ${job.changeCount})` : ''}</p>
          <div className="overflow-x-auto rounded-lg border border-line">
            <table className="w-full text-[12px]">
              <thead className="bg-canvas">
                <tr>
                  {['Day', 'PSD-ID', 'Agent', 'Field', 'Sheet (old)', 'ICX (new)'].map((h) => (
                    <th key={h} className="px-2 py-1.5 text-center font-medium text-ink-3">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {job.changes.map((c, i) => (
                  <tr key={i} className="border-t border-line">
                    <td className="px-2 py-1 text-ink-2">
                      {+c.date.slice(8)} {MONTH_ABBR[+c.date.slice(5, 7) - 1]}
                    </td>
                    <td className="px-2 py-1 text-ink-3">{c.id || '—'}</td>
                    <td className="px-2 py-1 text-ink">{c.name}</td>
                    <td className="px-2 py-1 text-ink-2">{c.field}</td>
                    <td className="px-2 py-1 text-right tabular text-ink-3">{c.old === null ? '—' : typeof c.old === 'number' ? c.old.toLocaleString('en-US') : c.old}</td>
                    <td className={clsx('px-2 py-1 text-right tabular font-medium', c.kind === 'changed' ? 'text-warn' : 'text-accent')}>
                      {c.next === null ? '—' : typeof c.next === 'number' ? c.next.toLocaleString('en-US') : c.next}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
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
                  <th className="px-2 py-1.5 text-center font-medium text-ink-3">{job.kind === 'daily' || job.units.some((u) => /^[dc]:/.test(u.key)) ? 'Date' : 'Week'}</th>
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
