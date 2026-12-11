import { CircleAlert, CircleCheck, CircleDashed, Database } from 'lucide-react'
import { useData } from '../../state/data'
import { fmtTimestamp } from '../../lib/format'
import { Badge } from '../ui/primitives'

/** Always tells the viewer how fresh the numbers are. Stale data is never presented as fresh. */
export function FreshnessBadge() {
  const { dataset } = useData()
  const f = dataset.freshness
  switch (f.status) {
    case 'none':
      return (
        <span title="No data synced yet. Add your Google Sheets in Data Sources.">
          <Badge icon={<CircleDashed size={12} />}>No data yet</Badge>
        </span>
      )
    case 'live':
      return (
        <Badge tone="good" icon={<CircleCheck size={12} />}>
          Live from Google Sheets
        </Badge>
      )
    case 'cached':
      return (
        <span title={`Last successful sync: ${fmtTimestamp(f.lastSuccessfulSync)}`}>
          <Badge tone="accent" icon={<Database size={12} />}>
            Synced {fmtTimestamp(f.lastSuccessfulSync)}
          </Badge>
        </span>
      )
    case 'stale':
      return (
        <span title={f.lastError ?? undefined}>
          <Badge tone="bad" icon={<CircleAlert size={12} />}>
            Out of date · last good sync {fmtTimestamp(f.lastSuccessfulSync)}
          </Badge>
        </span>
      )
  }
}
