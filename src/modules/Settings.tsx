import { useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import { Check, Loader2, Save } from 'lucide-react'
import { REPORTING_TZ_LABEL } from '../../shared/dates'
import { AUTO_SYNC_OPTIONS, DEFAULT_RANGE_LABELS, IDLE_SIGN_OUT_OPTIONS, type AppSettings, type DefaultRange, type SettingsErrors } from '../../shared/settings'
import { ApiError } from '../lib/api'
import { fmtTarget } from '../lib/format'
import { useSession } from '../state/session'
import { useSettings } from '../state/settings'
import { Button, Card, PageHeader, inputClass } from '../components/ui/primitives'

function Row({ label, note, children, error }: { label: string; note?: string; children: React.ReactNode; error?: string }) {
  return (
    <div className="flex flex-col gap-2 border-b border-line py-3.5 last:border-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-ink">{label}</div>
        {note && <div className="mt-0.5 text-[11px] text-ink-3">{note}</div>}
      </div>
      <div className="flex flex-col items-start gap-1 sm:items-end">
        {children}
        {error && <span className="text-[11px] text-bad">{error}</span>}
      </div>
    </div>
  )
}

function Seconds({ value, onChange, invalid, label }: { value: number; onChange: (v: number) => void; invalid?: boolean; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-ink-3">{Number.isFinite(value) && value > 0 ? `≤ ${fmtTarget(value)}` : ''}</span>
      <div className="relative w-32">
        <input
          type="number"
          min={1}
          step={1}
          aria-label={label}
          value={Number.isFinite(value) ? value : ''}
          onChange={(e) => onChange(e.target.value === '' ? NaN : Number(e.target.value))}
          className={clsx(inputClass, 'h-9 pr-14 text-right tabular', invalid && 'border-bad')}
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink-3">seconds</span>
      </div>
    </div>
  )
}

const same = (a: AppSettings, b: AppSettings) => JSON.stringify(a) === JSON.stringify(b)

export function SettingsPage() {
  const { mode } = useSession()
  const { settings, save } = useSettings()
  const [draft, setDraft] = useState<AppSettings>(settings)
  const [errors, setErrors] = useState<SettingsErrors>({})
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  useEffect(() => setDraft(settings), [settings])
  const dirty = useMemo(() => !same(draft, settings), [draft, settings])
  const preview = mode !== 'signedIn'

  const setTarget = (k: keyof AppSettings['slaTargets'], v: number) => setDraft((d) => ({ ...d, slaTargets: { ...d.slaTargets, [k]: v } }))

  const submit = async () => {
    setBusy(true)
    setErrors({})
    setFailure(null)
    try {
      await save(draft)
      setSaved(true)
      setTimeout(() => setSaved(false), 2500)
    } catch (e) {
      if (e instanceof ApiError && e.fieldErrors) setErrors(e.fieldErrors as SettingsErrors)
      else setFailure(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader
        actions={
          <div className="flex items-center gap-2">
            {saved && (
              <span className="flex items-center gap-1 text-xs font-medium text-good">
                <Check size={14} /> Saved
              </span>
            )}
            {dirty && (
              <Button variant="ghost" onClick={() => setDraft(settings)} disabled={busy}>
                Discard
              </Button>
            )}
            <Button variant="primary" onClick={submit} disabled={!dirty || busy || preview}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save changes
            </Button>
          </div>
        }
      />
      {failure && <div className="mb-4 rounded-lg bg-bad-soft px-4 py-2.5 text-xs text-bad">{failure}</div>}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="SLA targets" hint="An agent meets a target when the weekly, chat-weighted average is at or below it. Used on SLA Performance, Overview and reports.">
          <Row label="First response time (FRT)" error={errors.frtSec}>
            <Seconds label="FRT target in seconds" value={draft.slaTargets.frtSec} onChange={(v) => setTarget('frtSec', v)} invalid={!!errors.frtSec} />
          </Row>
          <Row label="Average response time (MRT)" error={errors.mrtSec}>
            <Seconds label="MRT target in seconds" value={draft.slaTargets.mrtSec} onChange={(v) => setTarget('mrtSec', v)} invalid={!!errors.mrtSec} />
          </Row>
          <Row label="Average handling time (AHT)" error={errors.ahtSec}>
            <Seconds label="AHT target in seconds" value={draft.slaTargets.ahtSec} onChange={(v) => setTarget('ahtSec', v)} invalid={!!errors.ahtSec} />
          </Row>
        </Card>

        <Card title="Automation target" hint="Containment rate = bot-only chats ÷ all chats. Months at or above the target show as Good.">
          <Row label="Containment rate target" error={errors.containmentTarget}>
            <div className="relative w-32">
              <input
                type="number"
                min={1}
                max={99}
                step={1}
                aria-label="Containment target in percent"
                value={Number.isFinite(draft.containmentTarget) ? Math.round(draft.containmentTarget * 100) : ''}
                onChange={(e) => setDraft((d) => ({ ...d, containmentTarget: e.target.value === '' ? NaN : Number(e.target.value) / 100 }))}
                className={clsx(inputClass, 'h-9 pr-8 text-right tabular', errors.containmentTarget && 'border-bad')}
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink-3">%</span>
            </div>
          </Row>
        </Card>

        <Card title="Data refresh" hint="The Refresh button in the top bar always reads the sheets at once. This setting controls the automatic refresh that runs when someone opens the dashboard.">
          <Row label="Automatic refresh" error={errors.autoSyncMinutes}>
            <select
              aria-label="Automatic refresh"
              className={clsx(inputClass, 'h-9 w-60')}
              value={draft.autoSyncMinutes}
              onChange={(e) => setDraft((d) => ({ ...d, autoSyncMinutes: Number(e.target.value) }))}
            >
              {AUTO_SYNC_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </Row>
        </Card>

        <Card title="Security" hint="Applies to everyone. A warning appears 1 minute before; any mouse, keyboard or touch activity keeps the session. Background refreshes don't count as activity.">
          <Row label="Sign out after inactivity" error={errors.idleSignOutMinutes}>
            <select
              aria-label="Sign out after inactivity"
              className={clsx(inputClass, 'h-9 w-60')}
              value={draft.idleSignOutMinutes}
              onChange={(e) => setDraft((d) => ({ ...d, idleSignOutMinutes: Number(e.target.value) }))}
            >
              {IDLE_SIGN_OUT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </Row>
        </Card>

        <Card title="Display">
          <Row label="Default date range" note="What the analytics pages show when opened." error={errors.defaultRange}>
            <select
              aria-label="Default date range"
              className={clsx(inputClass, 'h-9 w-60')}
              value={draft.defaultRange}
              onChange={(e) => setDraft((d) => ({ ...d, defaultRange: e.target.value as DefaultRange }))}
            >
              {(Object.keys(DEFAULT_RANGE_LABELS) as DefaultRange[]).map((k) => (
                <option key={k} value={k}>
                  {DEFAULT_RANGE_LABELS[k]}
                </option>
              ))}
            </select>
          </Row>
          <Row label="Region">
            <span className="text-[13px] text-ink-2">INR</span>
          </Row>
          <Row label="Reporting timezone" note="All dates and times in the sheets are read in this timezone.">
            <span className="text-[13px] text-ink-2">{REPORTING_TZ_LABEL} · Asia/Taipei</span>
          </Row>
        </Card>
      </div>
    </>
  )
}
