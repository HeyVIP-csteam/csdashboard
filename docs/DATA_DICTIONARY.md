# Data dictionary — INR

Source of every metric in the dashboard, based on the 2026 INR Google Sheets as
they exist today. The dashboard reads the sheets in their current layout; the
team does not need to change them. 2027 sheets are expected to keep the same layout.

Reporting timezone for all dates: **GMT+8**.

## Sources

Spreadsheets are **not** hard-coded. An Owner or Admin registers each one in the Data Sources
page (link or ID, report type, year). The report type selects the layout parser below.

| Source | Tabs read | Grain | Used for |
|---|---|---|---|
| INR Weekly & monthly chat report | `Jan` … `Dec`, `Chat Category ` | day × brand | Volume, automation, peaks, categories |
| CX INR Skill report | `Jan` … `Dec` | agent × reporting week | FRT, MRT, AHT, CSAT, agent volume |
| CX INR Mistake report | `Jan` … `Dec` | one QA finding | QA mistakes |

Tabs that are **not** read (derived summaries, helpers or hidden): `Overall`, ` Weekly`, `Traffic`
(weekly report); `Summary`, `SC cal…`, `SC(Digit format)`, `PLAN-A…`, `PLAN-B…` (skill report);
`Dropdown`, `SOP`, `CS summary`, `Yearly`, `Bot mistake` (mistake report). The dashboard
recomputes every summary from the raw tabs.

## Weekly & monthly chat report — month tabs

| Field | Cells | Type | Notes |
|---|---|---|---|
| Day | `A3:A33` ("Day -1" … "Day -31") | day of month | Combined with the tab's month and the file's year |
| Agent-assigned per brand | `B:F` (CX, MP, BJ, BV, Welcome) rows 3–33 | integer | Header row 2; block title row 1 "Chat Assigned to Agent" |
| Bot-only per brand | `I:M` (CX, MP, BJ, BV, Welcome) rows 3–33 | integer | Block title "Chat Not assigned to Agent (Only By Bot)" |
| Totals | `O:R`, row 34 | — | Ignored (recomputed) |

Blank brand cells are **no data**, not 0. Formula columns that show 0 for days not yet
entered (e.g. `P10:R33` in December) are ignored.

## Chat Category tab

Blocks per month (title row, then `TAG | DEPOSIT | WITHDRAW | Promotion | Game Issue | Account Issue`,
then one row per brand: CX, BJ, BV, MP, JW). `JW` is mapped to the `Welcome` brand.
Account Issue is absent in some months → null for those months.

## Skill report — month tabs

| Field | Cells | Type | Notes |
|---|---|---|---|
| PSD-ID | `A3:A17` | text | Agent key |
| Name | `B3:B17` | text | "Full name (nickname)" |
| Week blocks | `D:H`, `J:N`, `P:T`, `V:Z` | — | Week ranges read from row 1, e.g. "Week-2 (8-14)" |
| Total Chat | 1st column of block | integer | |
| FRT / MRT / AHT | 2nd–4th column | text "Xm Ys" → seconds | |
| CSAT | 5th column | rate 0–1 (formatted %) | Values > 1 are treated as typed percentages (2.6 → 2.6%) and flagged |

The `Monthly` block (rows 57+) and helper blocks (rows 114+, 170+) are ignored because they
average weeks equally and count empty weeks as 0.

## Mistake report — month tabs

| Field | Header text (varies by month) | Type |
|---|---|---|
| Date | `Date` | date — year is corrected to the file's year when it does not match (2026 file contains 2025 dates) |
| Agent | `CS Name` | text |
| Agent ID | `PSD ID` (July only) | text, optional |
| Type | `Subject` | one of the 9 types in the `Dropdown` tab |
| Chat reference | `Chat ID` / `Chat ID & Mistake screenshot` | URL |
| Remark | `Detailed Remark` | text |
| Logged by | `PIC` | text |

Columns are located **by header text**, not by position, because the order differs between months.

## Source-of-truth rules

- **Conversation volume** comes only from the Weekly & monthly chat report.
- **Agent metrics** come only from the Skill report. Its weekly chat totals are *not* added to
  daily volume (they describe the same CX agent chats).
- **QA rate** = QA findings ÷ CX agent-assigned chats (daily report), same dates.
- Known 2026 differences between the two files' monthly CX agent totals (e.g. Jan 69,948 vs
  71,936) are reported on the data checks page, not silently reconciled.

## Not available in the sheets

Hourly volume, resolved/pending status, bot handover, bot success/failure, Outsource agent
metrics. These metrics are not shown. They appear automatically if the data is added later.
