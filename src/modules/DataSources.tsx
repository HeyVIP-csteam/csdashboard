import { Database, KeyRound, Share2, TableProperties } from 'lucide-react'
import { Badge, Card, PageHeader } from '../components/ui/primitives'
import { DataTable } from '../components/ui/DataTable'

/**
 * Phase 2: describes the three real INR sources and how each is read.
 * Phase 3 turns this into the live Data Source Management System
 * (add / edit / disable / reconnect / remove, column mapping, test connection).
 */
const SOURCES = [
  {
    name: 'INR Weekly & monthly chat report',
    provides: 'Daily conversations per brand, agent vs bot · monthly chat categories',
    tabs: 'Jan … Dec (one tab per month), Chat Category',
    layout: 'Rows = Day 1–31. Columns A–F agent-assigned per brand, H–M bot-only per brand.',
    feeds: 'Overview, Daily Report, Peaks & Valleys, Automation, Chat Categories',
  },
  {
    name: 'CX INR Skill report',
    provides: 'Weekly FRT, MRT, AHT, CSAT and chats per Internal agent',
    tabs: 'Jan … Dec (one tab per month)',
    layout: 'Rows = agents (PSD-ID, name). Four week blocks per month: Total Chat, FRT, MRT, AHT, CSAT.',
    feeds: 'Overview, Daily Report (week), Agent Performance',
  },
  {
    name: 'CX INR Mistake report',
    provides: 'QA findings log',
    tabs: 'Jan … Dec (one tab per month)',
    layout: 'One row per finding: Date, CS Name, Subject (type), Chat ID, screenshot, remark, PIC.',
    feeds: 'QA Mistakes, Overview',
  },
]

export function DataSourcesPage() {
  return (
    <>
      <PageHeader title="Data Sources" description="The Google Sheets this dashboard reads. Each source is configured independently — adding next year’s sheets will not need code changes." />

      <div className="mb-4 flex items-center gap-2">
        <Badge tone="warn">Not connected yet</Badge>
        <span className="text-xs text-ink-3">Connection, sync and column mapping are built in Phase 3–4.</span>
      </div>

      <Card title="INR sources" subtitle="Read with the existing sheet layouts — no changes to your spreadsheets are needed">
        <DataTable
          rows={SOURCES}
          rowKey={(r) => r.name}
          columns={[
            { key: 'name', header: 'Source', render: (r) => <span className="flex items-center gap-2 font-medium text-ink"><Database size={14} className="text-ink-3" />{r.name}</span> },
            { key: 'provides', header: 'Provides', className: 'whitespace-normal min-w-56 text-ink-2', render: (r) => r.provides },
            { key: 'tabs', header: 'Tabs read', className: 'whitespace-normal min-w-40 text-ink-2', render: (r) => r.tabs },
            { key: 'feeds', header: 'Used by', className: 'whitespace-normal min-w-48 text-ink-2', render: (r) => r.feeds },
            { key: 'status', header: 'Status', render: () => <Badge>Not connected</Badge> },
          ]}
        />
        <div className="mt-4 space-y-2 text-xs text-ink-2">
          {SOURCES.map((s) => (
            <p key={s.name}>
              <strong className="text-ink">{s.name}:</strong> {s.layout}
            </p>
          ))}
        </div>
      </Card>

      <Card className="mt-4" title="How the connection will work">
        <ol className="grid gap-4 text-xs text-ink-2 md:grid-cols-3">
          <li className="flex gap-2.5">
            <KeyRound size={16} className="shrink-0 text-ink-3" />
            <p>
              <strong className="text-ink">1. Service account.</strong> A Google service account reads the sheets. Its key is stored only as a Cloudflare secret — never in code or in the browser.
            </p>
          </li>
          <li className="flex gap-2.5">
            <Share2 size={16} className="shrink-0 text-ink-3" />
            <p>
              <strong className="text-ink">2. Private sharing.</strong> Each sheet is shared with the service account as Viewer. “Anyone with the link” sharing can then be turned off.
            </p>
          </li>
          <li className="flex gap-2.5">
            <TableProperties size={16} className="shrink-0 text-ink-3" />
            <p>
              <strong className="text-ink">3. Sync & checks.</strong> Sheets are re-read on a schedule. Data checks flag issues such as wrong years, future days entered as 0, and percentages typed as whole numbers.
            </p>
          </li>
        </ol>
      </Card>
    </>
  )
}
