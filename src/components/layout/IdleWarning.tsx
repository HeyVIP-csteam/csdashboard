import { Clock } from 'lucide-react'
import { useSession } from '../../state/session'
import { Button } from '../ui/primitives'

/** Shown 60 s before the idle sign-out. Any mouse, keyboard or touch activity also keeps the session. */
export function IdleWarning() {
  const { idleWarning, stayActive, signOut } = useSession()
  if (idleWarning === null) return null
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-navy-950/40 p-4" role="alertdialog" aria-labelledby="idle-title">
      <div className="w-full max-w-sm rounded-2xl bg-surface p-6 shadow-pop">
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-warn-soft text-warn">
          <Clock size={18} />
        </div>
        <h2 id="idle-title" className="text-[15px] font-semibold text-ink">
          Still there?
        </h2>
        <p className="mt-1 text-[13px] text-ink-2">
          You’ll be signed out in <b className="tabular font-semibold text-ink">{idleWarning} s</b> because the dashboard hasn’t been used for a while.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button onClick={() => void signOut()}>Sign out</Button>
          <Button variant="primary" onClick={stayActive}>
            Stay signed in
          </Button>
        </div>
      </div>
    </div>
  )
}
