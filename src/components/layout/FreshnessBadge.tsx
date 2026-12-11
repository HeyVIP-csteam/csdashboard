import { CircleAlert, CircleCheck, Database, FlaskConical } from 'lucide-react'
import { useData } from '../../state/data'
import { fmtTimestamp } from '../../lib/format'
import { Badge } from '../ui/primitives'

/** Always tells the viewer how fresh the numbers are. Stale data is never presented as fresh. */
export function FreshnessBadge() {
  const { dataset } = useData()
  const f = dataset.freshness
  switch (f.status) {
    case 'demo':
      return (
        <span title="Demo data — numbers and names are not real. Real data appears once the Google Sheets are connected.">
          <Badge tone="warn" icon={<FlaskConical size={12} />}>
            Demo data
          </Badge>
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
