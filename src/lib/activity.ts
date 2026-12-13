/**
 * When the person last used the dashboard (mouse, keyboard, touch, scroll), shared between
 * open tabs through localStorage, so working in one tab keeps the others signed in too.
 * Sent to the API with every call (IDLE_HEADER) so background refreshes don't count as activity.
 */
const KEY = 'hv-last-activity'
let last = Date.now()

function read(): number {
  try {
    const v = Number(localStorage.getItem(KEY))
    if (Number.isFinite(v) && v > last) last = v
  } catch {
    /* storage unavailable */
  }
  return last
}

export function markActive(): void {
  const now = Date.now()
  if (now - last < 5000) return // at most every 5 s
  last = now
  try {
    localStorage.setItem(KEY, String(now))
  } catch {
    /* storage unavailable */
  }
}

/** Seconds since the last activity in any tab. */
export function idleSeconds(): number {
  return Math.max(0, Math.floor((Date.now() - read()) / 1000))
}

if (typeof window !== 'undefined') {
  for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll']) window.addEventListener(ev, markActive, { passive: true, capture: true })
}
