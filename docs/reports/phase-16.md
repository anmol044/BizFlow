# Phase 16 — Advanced accounting and financial management

Completed locally in the main BizFlow workspace. Deployment remains paused.

**Review required before relying on the balances.** Both local businesses showed a difference between current inventory valuation and the stock ledger. Across 12 derived events, receivables, supplier payables, customer advances and exchange clearing reconciled. No unverified receipts were found in this sample. The cause of the stock differences is unconfirmed. No opening entries, corrective journals or period closures were made for either business.

## Using Accounting

1. Sign in as owner or manager, open Accounting and select a month. Use Statement to switch between reports. Export CSV includes all rows, including those beyond the 25-row page. Exports preserve signed values and guard against spreadsheet formulas.
2. Start with Reconciliation. Compare current SKU quantities and costs against verified opening records, purchase receipts and stock adjustments. A current purchase price can differ from the cost used in the ledger. Investigate each difference before posting an adjustment.
3. Select an account in General ledger to trace its opening balance and running totals. Check the Journal and Trial balance, then review Profit and loss, Balance sheet and Cash flow.
4. Owners can record supported opening balances, capital, drawings and adjustments. Reverse a mistake once with a reason. Review manual journal history and period history before closing.
5. Closing freezes the monthly report. Operational activity continues. Refresh to check for source changes. An owner can reopen with a reason, review updated figures and close again.

[Chrome at 375 px](phase-16-evidence/chrome-accounting-375.png) · [Edge at 1440 px](phase-16-evidence/msedge-accounting-1440.png)

## Implementation and financial rules

The 14 views also include Chart of accounts, Receivables, Payables, Inventory valuation and Financial ratios. Analytics has a separate operating profit statement and period CSV. The books use 20 fixed accounts across assets, liabilities, equity, income and expenses. The backend derives automatic INR double-entry journals from business records on demand. It persists manual journals and period snapshots. Checks cover equal debits and credits, the balance sheet equation and cash roll-forward.

| Source | Treatment |
| --- | --- |
| Sales | Recognize revenue excluding tax and release cost at the sale-time snapshot. Split receipts settle the invoice. Tax is tracked separately. |
| Collections | Count invoice payments once. Only excess collections create advances. Store credit use and restoration are noncash. |
| Returns and cancellations | Post on event dates. Good stock returns to inventory. Damaged items retain a damage cost. Exchange clearing offsets the replacement. Analytics can restate the original sale month instead. |
| Purchases | Verified received purchases include freight. Split settlements reduce supplier debt. Flag unsupported legacy receipts and exclude them from automatic postings. |
| Expenses | Include posted expenses only. Reverse voids at the later of the expense date and void event. |
| Inventory | Compare current quantity times latest purchase cost by SKU with book value. Past months show ledger value only. Missing opening and adjustment costs require verified evidence. |

Profit and cash flow cover the selected month. Trial balance and balance sheet are cumulative. There is no automatic year-end transfer. Cash includes bank and digital balances. Opening entries and their reversals appear separately. Whole manual journals involving capital, drawings or loans are financing, fixed assets are investing and retained earnings are adjustments. Other movements are operating. Split mixed-purpose journals to preserve classification. Journal entries do not transfer funds.

### Indicators

The report shows 16 ratios plus working capital. Margins use gross, operating and pre-income-tax profit divided by net sales. Liquidity includes current, quick and cash ratios. Current assets exclude fixed assets and current liabilities exclude loans. Working capital is current assets less current liabilities.

Turnover uses cost of goods sold over average stock, all net sales over average receivables, and verified purchases over average payables. Averages use opening and closing balances. Other measures cover liabilities to equity, loans to equity, liabilities to assets, return on assets, return on equity, asset turnover and operating expenses to sales. Returns use closing balances. Figures are unannualized. Nonpositive denominators yield unavailable results.

## Permissions and integrity

GET /api/v1/businesses/{id}/accounting?month=YYYY-MM serves owners and managers. Employees are denied. Owner-only POST operations under accounting/journal and accounting/period enforce business scope and record audit history. Journal validation covers 2–30 distinct accounts, positive line amounts and matching totals in application and database checks. Opening entries use balance sheet accounts. Request identifiers protect retries. Period actions require reasons and check version and source digest. Closed months block manual entries. Late source changes trigger a warning while the snapshot stays frozen.

Core files include backend/src/ledger.ts, statements.ts and accounting.ts, frontend/src/analytics/Books.tsx and AccountTable.tsx. API, OpenAPI, schema, security and decision documentation were updated.

## Migration and recovery

Before migration 17, the local backup catalog was checked with pg_restore. Backup location is C:/Users/anmol/AppData/Local/BizFlow/Backups/before-phase16-1798179453539.dump. The real backup was not restored. Migration 202612230003_accounting preserved the reversal foreign key and added Journal, PeriodAction and valid_journal. Prisma reported current status. Both new tables started empty. Checked historical counts and aggregates matched for sales, sale lines, product stock, payments, purchases, supplier payments, customer credit, expenses and credit notes.

## Verification

| Check | Result |
| --- | --- |
| Frontend and backend lint, TypeScript and production builds | Passed |
| Frontend | 52 passed across 14 files |
| Backend unit | 19 passed across 5 files |
| Isolated PostgreSQL integration | 11 passed across 11 files |
| Chrome and Edge | Passed at 375, 768 and 1440 px. Checked ledger, trial balance, opening entry, reconciliation, close, reopen and downloaded CSV. |
| Disposable database restore | 27 tables and constraints matched |

The browser fixture opened with five units costing ₹7 each against ₹35 capital. A ₹20 sale released ₹7 cost. The CSV showed ₹13 profit. Closing cash of ₹20 and stock of ₹28 matched capital plus profit of ₹48.

Additional cases covered ₹24 collected against ₹20 due, ₹4 outstanding on a ₹7 purchase after ₹3 payment, damaged returns, exchanges, cancellations across tax periods, duplicate submissions, unauthorized and cross-business access, unbalanced entries and amounts beyond JavaScript’s safe integer range. A late ₹0.01 expense flagged a frozen period and changed the result by −₹0.01 after reopening. Testing caught a stock row collection overwriting a scalar balance. The fields were separated and checks rerun.

## Remaining limits

Resolve the two stock differences before financial sign-off. Full-history calculations need sustained-load testing. Firefox, WebKit and physical devices remain unverified. The previous audit reported two high findings in Prisma’s mysql2 dependency chain. The audit was not repeated this phase. A PostgreSQL client warning about overlapping queries remains. No independent statutory or tax review, production infrastructure verification or public deployment was performed.
