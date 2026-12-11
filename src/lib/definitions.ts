/** Plain-language metric definitions shown in tooltips. Must match shared/kpi.ts and docs/KPI_FORMULAS.md. */
export const DEF = {
  total: 'Agent-assigned chats + bot-only chats, summed over the selected days and brands. Source: Weekly & monthly chat report.',
  agent: 'Chats assigned to an agent ("Chat Assigned to Agent").',
  bot: 'Chats handled only by the bot, never assigned to an agent ("Chat Not assigned to Agent (Only By Bot)").',
  automation: 'Bot-only chats ÷ (bot-only + agent-assigned chats).',
  avgDaily: 'Total conversations ÷ number of days that have data. Days not yet entered are excluded, not counted as 0.',
  frt: 'First response time. Average of weekly agent FRT, weighted by each week’s chat count; weeks with no chats are excluded. Internal CX team only.',
  mrt: 'Average response time between messages. Weighted by chat count like FRT. Internal CX team only.',
  aht: 'Average handling time per chat. Weighted by chat count like FRT. Internal CX team only.',
  csat: 'CSAT (customer rating rate): share of chats in which the customer left a rating. Higher means more customers gave feedback. Weighted by chat count.',
  qa: 'Number of QA findings logged in the Mistake report for the selected dates.',
  qaRate: 'QA findings per 1,000 CX agent-assigned chats (the brand the Internal team handles) over the same dates.',
} as const
