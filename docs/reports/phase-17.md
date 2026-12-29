# Phase 17 — Cash closing and Galla management

Completed locally in the main BizFlow workspace. Deployment remains paused. No real drawer was opened or closed during verification.

[Mobile screenshot](phase-17-evidence/closing-375.png) · [Desktop screenshot](phase-17-evidence/closing-1440.png)

## Daily workflow

1. Choose Cash closing and verify the business and IST date. A manager or owner enters the float held before that day's transactions. Use the opening cash field or denomination calculator. Enter zero explicitly for an empty drawer. The opening is independent of yesterday's closing. Corrections require a note.
2. At shift changes, select Shift handover. Employees see this action directly for the current day after opening. Count the shared drawer and include a shift note. Management sees the actor, time, amount and difference. Handovers do not restart the daily total.
3. Refresh before counting at day end. Check the ledger movements and compare the cash count and actual net UPI and card records with expectations. Use negative digital totals if outflows exceeded receipts. Explain any discrepancy. Switching actions clears the previous amounts to avoid carrying closing cash into an opening correction.
4. Confirm daily close. Review Drawer history and Ledger movements, each with a CSV download. History shows actual counts, channel differences, author, time and note. Use the date selector for prior days.
5. If a late entry changes the report, refresh to see a warning and updated expectations. Only an owner can reopen with a reason. Review, recount and close again. The earlier snapshot stays in history.

## Calculations and scope

One shared drawer per business per IST date. Expected cash equals confirmed opening plus signed CASH ledger movements for the entire business day. Accounting opening journals and their reversals are excluded. The day's movements include receipts, refunds, supplier payments, expenses, reversals and non-opening manual cash postings. Source posting dates follow Accounting, including backdated expenses.

UPI and card use signed bank movements classified by original payment method. Supplier splits allocate the recorded UPI outflow and the remaining card outflow. Other bank activity stays separate. Exchanges and customer credit do not count as cash. The original accounting journal calculation remains unchanged.

Differences equal actual less expected. Negative means shortage and positive means excess. No automatic adjustments, transfers or write-offs. The calculator uses integer paise for notes and coins from ₹500 through ₹1 plus 0–99 paise. Only the submitted total is retained. The actual amount field can override a calculator result.

## Access and data integrity

Employees have current-day handover access and cannot retrieve management totals or history. Managers and owners may record openings, corrections, handovers and closings. Owners alone may reopen. Every handover requires a note so employees need no access to the expected cash balance.

The authenticated business API checks tenant membership. Reads use a consistent transaction. Writes compare the source digest and version under serializable isolation. Unique versions protect competing writes. Each accepted action and its audit event commit together. A conflict requires refreshing and reviewing the report. The lock covers drawer actions. Operations and monthly accounting controls remain independent.

Migration 18 (202612240001_drawer) added DrawerAction. The pre-migration backup catalog was checked at C:/Users/anmol/AppData/Local/BizFlow/Backups/before-phase17-1798180957071.dump. All 26 existing application table row counts matched after migration. The drawer table was empty and Prisma reported current status. The real backup was not restored.

## Verification

| Check | Result |
| --- | --- |
| Frontend and backend lint, type checking and production builds | Passed |
| Frontend | 54 tests passed, including exact denomination totals and invalid inputs |
| Backend unit | 19 tests passed |
| Isolated PostgreSQL | 12 integration tests passed |
| Chrome and Edge | Calculator, opening, action switching, close, reopen and layout checks at 375, 768 and 1440 px |
| Disposable PostgreSQL backup and restore | 28 tables and constraints verified |

The integration fixture opened at ₹100. A ₹20 sale split into ₹10 cash, ₹6 UPI and ₹4 card produced ₹110 expected cash. A ₹109 count produced a ₹1 shortage. Closing without an explanation failed. Two simultaneous submissions returned one success and one conflict. A late ₹0.01 expense changed live expected cash to ₹109.99 while the closed report retained ₹110. The test also checked stale submissions, employee privacy, tenant denial, manager reopening denial, required owner reason and four audit records.

The browser fixture used a ₹100 opening and ₹20 net cash movement. The resulting ₹120 expected amount was checked visually. Browser tests used disposable data. The local business database received only the migration.

## Remaining limits

- Digital settlement amounts are entered manually. No bank or UPI provider integration. This workflow assumes all relevant business CASH entries affect the shared drawer.
- The ledger reads historical records through the selected date. Large-history performance remains unmeasured. Refresh is needed to detect later activity.
- Firefox, WebKit and physical devices remain unverified. The existing PostgreSQL overlapping-query deprecation warning persists.
- The earlier inventory reconciliation differences and dependency audit findings were outside this phase. No production readiness assessment or deployment was performed.
