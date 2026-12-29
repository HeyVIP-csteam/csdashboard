/**
 * Agent identity across sheets and years.
 *
 * Agents are keyed by team + PSD-ID. A PSD-ID can be given to someone else in a later year
 * (e.g. AB-00001 = one person in 2026, someone else in 2027). Rows that share an ID but whose names have
 * nothing in common are kept apart: the later person's rows get "ID · year" as their ID, so a
 * date range across both years never adds two people together.
 */
import type { AgentWeekly, Dataset } from './types'

const words = (s: string): string[] => (s.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => w.length >= 3)

/** Same person? True when the names share a word of 3+ letters ("Ravi Shan (Rani)" / "Ravi Shankar (Rani)"). */
export function namesCompatible(a: string, b: string): boolean {
  const wa = words(a)
  const wb = words(b)
  if (!wa.length || !wb.length) return true // nothing to compare: do not split
  const ja = wa.join('')
  const jb = wb.join('')
  if (ja.includes(jb) || jb.includes(ja)) return true
  return wa.some((w) => wb.includes(w) || jb.includes(w)) || wb.some((w) => ja.includes(w))
}

export function separateReusedIds(ds: Pick<Dataset, 'agentWeekly' | 'mistakes' | 'agentDaily'>): void {
  const groups = new Map<string, AgentWeekly[]>()
  for (const r of ds.agentWeekly) {
    const k = `${r.team}|${r.agentId}`
    const g = groups.get(k)
    if (g) g.push(r)
    else groups.set(k, [r])
  }
  // team|id → people: [{ name, id }], first (earliest) person keeps the plain ID
  const people = new Map<string, { name: string; id: string }[]>()
  for (const [k, rows] of groups) {
    rows.sort((a, b) => a.weekStart.localeCompare(b.weekStart))
    const list: { name: string; id: string }[] = []
    for (const r of rows) {
      let p = list.find((x) => namesCompatible(x.name, r.agentName))
      if (!p) {
        p = { name: r.agentName, id: list.length ? `${r.agentId} · ${r.weekStart.slice(0, 4)}` : r.agentId }
        list.push(p)
      }
      r.agentId = p.id
    }
    if (list.length > 1) people.set(k, list)
  }
  if (!people.size) return
  // Daily rows follow the weeks they belong to.
  for (const d of ds.agentDaily ?? []) {
    const list = people.get(`${d.team}|${d.agentId}`)
    const hit = list?.filter((p) => namesCompatible(p.name, d.agentName))
    if (hit?.length === 1) d.agentId = hit[0].id
  }
  for (const m of ds.mistakes) {
    if (!m.agentId || !m.team) continue
    const list = people.get(`${m.team}|${m.agentId}`)
    if (!list) continue
    const hit = list.filter((p) => namesCompatible(p.name, m.agentName))
    if (hit.length === 1) m.agentId = hit[0].id
    else m.agentId = null // unclear: linked by name instead
  }
}
