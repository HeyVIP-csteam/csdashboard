import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import clsx from 'clsx'
import { Download, Printer } from 'lucide-react'
import { addDays, monthEnd, monthOf, monthStart, weekStartOf, type DateRange } from '../../shared/dates'
import type { Team } from '../../shared/types'
import { buildModel, KIND_LABEL, periodLabel, reportFileName, SECTION_LABEL, type ReportKind, type ReportSection } from '../reports/model'
import { renderReport } from '../reports/template'
import { fmtMonth } from '../lib/format'
import { useData } from '../state/data'
import { useSession } from '../state/session'
import { Button, Card, EmptyState, Segmented, inputClass } from '../components/ui/primitives'
import { DateRangePicker, buildDayPresets, buildRangePresets, useToday } from '../components/ui/DateRangePicker'

const KINDS: ReportKind[] = ['daily', 'weekly', 'monthly', 'custom']
const ALL_SECTIONS: ReportSection[] = ['volume', 'automation', 'sla', 'qa', 'peaks']

/** Turns the logo into a data URL once, so the downloaded file needs no network. */
function useLogoDataUrl() {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    fetch(`${import.meta.env.BASE_URL}heyvip-logo.webp`)
      .then((r) => (r.ok ? r.blob() : Promise.reject()))
      .then(
        (b) =>
          new Promise<string>((res, rej) => {
            const fr = new FileReader()
            fr.onload = () => res(String(fr.result))
            fr.onerror = rej
            fr.readAsDataURL(b)
          }),
      )
      .then((u) => alive && setUrl(u))
      .catch(() => {
        /* the report falls back to a text wordmark */
      })
    return () => {
      alive = false
    }
  }, [])
  return url
}

function Label({ children }: { children: React.ReactNode }) {
  return <div className="mb-1.5 text-xs font-medium text-ink-2">{children}</div>
}

export function ReportsPage() {
  const { allData, latestDate, earliestDate, isEmpty, hasTeams } = useData()
  const { user, name } = useSession()
  const today = useToday()
  const [params] = useSearchParams()
  const logo = useLogoDataUrl()
  const frame = useRef<HTMLIFrameElement>(null)

  const [kind, setKind] = useState<ReportKind>(() => (KINDS.includes(params.get('type') as ReportKind) ? (params.get('type') as ReportKind) : 'monthly'))
  const [day, setDay] = useState(() => params.get('date') ?? latestDate)
  const [dayPreset, setDayPreset] = useState<string | null>('custom')
  const months = useMemo(() => [...new Set(allData.daily.map((d) => monthOf(d.date)))].sort().reverse(), [allData.daily])
  const [month, setMonth] = useState(() => monthOf(latestDate))
  const rangePresets = useMemo(() => buildRangePresets(today), [today])
  const [custom, setCustom] = useState<DateRange>(() => rangePresets.find((p) => p.id === 'last30')!.range)
  const [customPreset, setCustomPreset] = useState<string | null>('last30')
  const [team, setTeam] = useState<Team | 'all'>('all')
  const [sections, setSections] = useState<ReportSection[]>(ALL_SECTIONS)

  useEffect(() => {
    if (!months.includes(month) && months[0]) setMonth(months[0])
  }, [months, month])

  const range: DateRange = useMemo(() => {
    if (kind === 'daily') return { from: day, to: day }
    if (kind === 'weekly') {
      const from = weekStartOf(day)
      return { from, to: addDays(from, 6) }
    }
    if (kind === 'monthly') {
      // A month still in progress ends at the latest day with data, so it compares like for like.
      const end = monthEnd(month)
      return { from: monthStart(month), to: end > latestDate && monthOf(latestDate) === month ? latestDate : end }
    }
    return custom
  }, [kind, day, month, custom, latestDate])

  const html = useMemo(
    () => (isEmpty ? '' : renderReport(buildModel({ kind, range, team, sections, data: allData, generatedBy: user?.email ?? name, generatedAt: new Date() }), logo)),
    [kind, range, team, sections, allData, user, name, logo, isEmpty],
  )

  const download = () => {
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = reportFileName(kind, range, team)
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  // The preview runs without access to the dashboard (sandboxed), so it is asked to print itself.
  const print = () => frame.current?.contentWindow?.postMessage('heyvip-report:print', '*')
  const toggle = (s: ReportSection) => setSections((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : ALL_SECTIONS.filter((x) => x === s || cur.includes(x))))
  const dayPresets = useMemo(() => buildDayPresets(today, latestDate), [today, latestDate])

  if (isEmpty)
    return (
      <Card>
        <EmptyState title="No data yet">Reports are built from synced data. Press Refresh in the top bar first.</EmptyState>
      </Card>
    )

  return (
    <div className="grid gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
      <Card title="Report" className="self-start xl:sticky xl:top-[140px]">
        <div className="space-y-5">
          <div>
            <Label>Type</Label>
            <div className="grid grid-cols-2 gap-1.5">
              {KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKind(k)}
                  aria-pressed={kind === k}
                  className={clsx('h-9 rounded-lg border text-[13px] font-medium transition-colors', kind === k ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface text-ink-2 hover:bg-canvas')}
                >
                  {k === 'custom' ? 'Custom' : KIND_LABEL[k].replace(' Report', '')}
                </button>
              ))}
            </div>
          </div>

          <div>
            <Label>{kind === 'daily' ? 'Day' : kind === 'weekly' ? 'Week (Mon – Sun) containing' : kind === 'monthly' ? 'Month' : 'Period'}</Label>
            {kind === 'monthly' ? (
              <select aria-label="Month" className={clsx(inputClass, 'h-9')} value={month} onChange={(e) => setMonth(e.target.value)}>
                {months.map((m) => (
                  <option key={m} value={m}>
                    {fmtMonth(m, 'long')}
                    {m === monthOf(latestDate) && latestDate < monthEnd(m) ? ' (to date)' : ''}
                  </option>
                ))}
              </select>
            ) : kind === 'custom' ? (
              <DateRangePicker
                align="left"
                value={custom}
                presetId={customPreset}
                presets={rangePresets}
                min={earliestDate}
                max={today}
                today={today}
                onApply={(r, id) => {
                  setCustom(r)
                  setCustomPreset(id)
                }}
              />
            ) : (
              <DateRangePicker
                align="left"
                mode="single"
                value={{ from: day, to: day }}
                presetId={dayPreset}
                presets={dayPresets}
                min={earliestDate}
                max={today}
                today={today}
                onApply={(r, id) => {
                  setDay(r.from)
                  setDayPreset(id)
                }}
              />
            )}
            <div className="mt-1.5 text-[11px] text-ink-3">{periodLabel(kind, range)}</div>
          </div>

          {hasTeams && (
            <div>
              <Label>Team the report opens with</Label>
              <Segmented
                value={team}
                onChange={setTeam}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'Internal', label: 'Internal' },
                  { value: 'Outsource', label: 'Outsource' },
                ]}
              />
            </div>
          )}

          <div>
            <Label>Sections</Label>
            <div className="space-y-1">
              {ALL_SECTIONS.map((s) => {
                const off = s === 'peaks' && kind === 'daily'
                return (
                  <label key={s} className={clsx('flex items-center gap-2.5 rounded-md px-1 py-1.5 text-[13px]', off ? 'text-ink-3' : 'cursor-pointer text-ink')}>
                    <input type="checkbox" className="accent-accent" checked={sections.includes(s) && !off} disabled={off} onChange={() => toggle(s)} />
                    {SECTION_LABEL[s]}
                    {off && <span className="text-[11px]">(not for one day)</span>}
                  </label>
                )
              })}
            </div>
          </div>

          <div className="space-y-2 border-t border-line pt-4">
            <Button variant="primary" className="w-full justify-center" onClick={download}>
              <Download size={14} /> Download HTML
            </Button>
            <Button className="w-full justify-center" onClick={print}>
              <Printer size={14} /> Print / Save as PDF
            </Button>
            <p className="text-[11px] leading-relaxed text-ink-3">The HTML file is interactive and works offline: contents menu, sorting, search, agent details and team switch. For a PDF, choose “Save as PDF” in the print window.</p>
          </div>
        </div>
      </Card>

      <div className="min-w-0 overflow-hidden rounded-xl border border-line bg-[#eef1f5] shadow-card">
        <iframe ref={frame} title="Report preview" srcDoc={html} sandbox="allow-scripts allow-modals allow-popups allow-popups-to-escape-sandbox" className="h-[calc(100vh-170px)] min-h-[640px] w-full border-0" />
      </div>
    </div>
  )
}
