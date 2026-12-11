# KPI formulas

All formulas live in `shared/kpi.ts`; the dashboard and the reports use the same code.
`null` means "no data recorded" and is shown as **N/A**. It is never treated as 0.

| Metric | Formula | Aggregation |
|---|---|---|
| Total conversations | agent-assigned + bot-only | sum over days × brands |
| Agent-handled | "Chat Assigned to Agent" | sum |
| Bot-handled | "Chat Not assigned to Agent (Only By Bot)" | sum |
| Containment rate (automation) | bot ÷ (bot + agent) | computed from the summed totals, never averaged; target 50% — Good ≥ 50%, Low < 50% |
| Avg per day | total ÷ days with data | days not yet entered are excluded |
| FRT / MRT / AHT | Σ(weekly value × weekly chats) ÷ Σ(weekly chats) | weeks with 0 chats or no value are excluded |
| CSAT (rating rate) | Σ(weekly rate × weekly chats) ÷ Σ(weekly chats) | same weighting |
| QA mistakes | count of findings | by finding date |
| % change | (current − previous) ÷ previous | null if previous is 0 or missing |
| Rate change | (current − previous) × 100, in points | |

## SLA targets and status (SLA Performance)

| SLA | Target |
|---|---|
| FRT | ≤ 60 s |
| MRT | ≤ 2 m |
| AHT | ≤ 6 m |

- **SLA compliance** = agents meeting the target ÷ agents with a measured value (volume-weighted average over the period).
- **Status** per agent, month or week: **Good** = all three met, **Normal** = two met, **Average** = one or none.
- Targets live in `SLA_TARGETS` in `shared/kpi.ts`.

## One source per metric

Every metric uses a single source. Metrics that would combine sources (for example a QA rate
per 1,000 chats, or bot time saved using agent AHT) are deliberately not shown, so daily volume,
weekly agent metrics and QA findings are never mixed in one number.

## Periods

- **Previous period** = the same number of days immediately before the selected range.
- **Relative presets** (last 7/30 days, this month…) end on the latest day that has data,
  so days not yet entered never count as zero.
- **Agent weeks in a range** = reporting weeks lying fully inside it; for ranges shorter
  than a week (Daily Report) the week containing the day is used.

## Why weighting matters

The skill sheet's monthly figure averages the four weeks equally and counts an empty week as 0.
Example (November 2026): an agent with FRT 21 s (1,276 chats) and 22 s (418 chats) in weeks 1–2
and no chats in weeks 3–4 shows **10 s** in the sheet. The weighted figure is **21 s**.
