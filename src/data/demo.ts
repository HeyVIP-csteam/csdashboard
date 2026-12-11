/**
 * DEMO DATA — for UI development only (Phase 2).
 *
 * Generated deterministically from a fixed seed. It mimics the *shape* of the
 * real INR sheets (daily brand volume split agent/bot, weekly agent metrics,
 * QA log) but every number and every name is invented.
 * The UI shows a "Demo data" banner whenever this dataset is in use, and it is
 * never used once a real data source is connected.
 */
import { BRANDS, MISTAKE_TYPES, type AgentWeekly, type Brand, type DailyVolume, type Dataset, type QaMistake } from '../../shared/types'
import { eachDay, monthEnd, weekdayIndex } from '../../shared/dates'

function mulberry32(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const DEMO_FROM = '2026-01-01'
const DEMO_TO = '2026-12-10' // data "entered" up to here; later days have no data

const BRAND_BASE: Record<Brand, number> = { CX: 3600, MP: 260, BJ: 620, BV: 420, Welcome: 40 }
const BRAND_BOT_SHARE: Record<Brand, number> = { CX: 0.42, MP: 0.45, BJ: 0.5, BV: 0.4, Welcome: 0.45 }
const WEEKDAY_FACTOR = [1.0, 0.95, 0.97, 1.02, 1.08, 1.18, 1.12]

export function buildDemoDataset(): Dataset {
  const rnd = mulberry32(20261211)
  const daily: DailyVolume[] = []
  for (const date of eachDay({ from: DEMO_FROM, to: DEMO_TO })) {
    const month = Number(date.slice(5, 7))
    const season = 1 + 0.25 * Math.cos(((month - 2) / 12) * Math.PI * 2) // busier early in the year
    const botShift = [0.22, 0.02, -0.04, 0.0, 0.03, -0.02, 0.06, 0.1, 0.04, -0.03, 0.08, 0.05][month - 1] // demo containment varies by month
    for (const brand of BRANDS) {
      const base = BRAND_BASE[brand] * season * WEEKDAY_FACTOR[weekdayIndex(date)] * (0.85 + rnd() * 0.3)
      const share = Math.min(0.8, Math.max(0.2, BRAND_BOT_SHARE[brand] + botShift + (rnd() - 0.5) * 0.08))
      const bot = Math.round(base * share)
      daily.push({ date, brand, bot, agent: Math.round(base) - bot })
    }
  }

  const agents = Array.from({ length: 15 }, (_, i) => ({
    agentId: `DEMO-${String(i + 1).padStart(2, '0')}`,
    agentName: `Demo Agent ${String.fromCharCode(65 + i)}`,
    skill: 0.8 + rnd() * 0.5,
  }))

  const agentWeekly: AgentWeekly[] = []
  for (let m = 1; m <= 12; m++) {
    const month = `2026-${String(m).padStart(2, '0')}`
    const end = monthEnd(month)
    const weeks: [string, string][] = [
      [`${month}-01`, `${month}-07`],
      [`${month}-08`, `${month}-14`],
      [`${month}-15`, `${month}-21`],
      [`${month}-22`, end],
    ]
    weeks.forEach(([ws, we], wi) => {
      if (ws > DEMO_TO) return
      for (const a of agents) {
        const off = rnd() < 0.08 // on leave that week
        const chats = off ? 0 : Math.round((900 + rnd() * 900) * (we < DEMO_TO ? 1 : 0.4))
        agentWeekly.push({
          month,
          weekIndex: wi + 1,
          weekStart: ws,
          weekEnd: we,
          agentId: a.agentId,
          agentName: a.agentName,
          team: 'Internal',
          chats,
          frtSec: off ? null : Math.round((12 + rnd() * 14) * a.skill),
          mrtSec: off ? null : Math.round((22 + rnd() * 25) * a.skill),
          ahtSec: off ? null : Math.round((230 + rnd() * 140) * a.skill),
          csatRate: off ? null : Math.round((0.015 + rnd() * 0.02) * 1000) / 1000,
        })
      }
    })
  }

  const mistakes: QaMistake[] = []
  let id = 1
  for (const date of eachDay({ from: DEMO_FROM, to: DEMO_TO })) {
    if (rnd() < 0.3) {
      const a = agents[Math.floor(rnd() * agents.length)]
      const weights = [1, 5, 2, 4, 1, 2, 1, 0.3, 0.1]
      let pick = rnd() * weights.reduce((x, y) => x + y, 0)
      let ti = 0
      while ((pick -= weights[ti]) > 0) ti++
      mistakes.push({
        id: `demo-${id++}`,
        date,
        agentName: a.agentName,
        agentId: a.agentId,
        type: MISTAKE_TYPES[ti],
        chatRef: `demo-chat-${Math.floor(rnd() * 1e6)}`,
        remark: 'Demo remark — not a real QA finding.',
        pic: 'Demo QA',
      })
    }
  }

  return {
    daily,
    agentWeekly,
    mistakes,
    freshness: { status: 'demo', lastSuccessfulSync: null, lastAttempt: null, lastError: null },
  }
}

export const DEMO_LATEST_DATE = DEMO_TO
export const DEMO_EARLIEST_DATE = DEMO_FROM
