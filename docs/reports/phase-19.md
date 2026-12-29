# Phase 19 — BizFlow audit and stabilization

Local audit of the main workspace. Deployment remains paused. The local branch was six commits behind the last recorded origin/main. No remote update, push, publication, live migration or corrective journal was performed.

## What changed

| Area | Evidence and action |
| --- | --- |
| Dependencies | The backend full and production-only npm audits reported two high findings on the same Prisma/mysql2 path. Stable Prisma 7.10.1 pinned mysql2 3.24.4. Scoped the approved override to Prisma and resolved mysql2 3.27.0. The frontend, backend and backend production-only audits reported zero known findings after remediation. Prisma client generation succeeded. Recheck the override when upgrading Prisma. |
| Accounting | A disposable test changed six units from ₹7 to ₹8 each. Valuation rose from ₹42 to ₹48 but the review token stayed unchanged. The failing assertion reproduced the bug before the fix. Review tokens now include the report date and inventory rows. A stale close returns 409. A later cost edit flags a current-month closure while preserving its ₹42 snapshot. Historical comparisons still use the underlying source records because historical SKU costs are unavailable. |
| Cash closing | The previous drawer calculation loaded every prior invoice. Restrict reads to invoices with payments or credit notes in the IST day, relevant purchases, collections, expenses, voids and journals. Retain the applicable invoices' history for cumulative returns. Keep unverified purchase warnings and sort them consistently. The cross-midnight test verifies a payment on an earlier invoice remains in today's totals. |
| Analytics | Reuse a single calculation for each line across total, product, category and time buckets. Skip proration for zero returns. Added a regression covering revenue, cost, discount, units and gross profit in all four buckets. |
| Public demo | The item subtitle always showed a multiplier of one even when the visitor changed quantities. It now shows the selected quantity. The browser test checks the updated multiplier. |
| Inventory | The small-screen table clipped additional columns outside the visible area. Added labelled, focusable scroll regions, column header scope, focus outlines and narrow-screen scroll hints to both products and CSV preview. |
| Verification | Extended browser coverage to inventory, customers, suppliers and purchases, including 320 and 1024 px. WebKit upgraded assets to HTTPS under Helmet on the HTTP fixture. Extra-engine tests now use an ephemeral loopback TLS certificate. Their test browser contexts accept this self-signed certificate. Production headers are unchanged. |

## Fractional return correction

Analytics and Accounting now share the same half-up rounding to paise. For each invoice line Analytics subtracts the rounded cost of all good units returned to date from the rounded original cost. Damaged units still reduce sold units but retain their cost. Accounting shows that damage separately as an expense. Compare the combined cost effect across the same transactions. Gross margin and reporting periods can still differ.

At ₹1.01 per kg, the five new regression cases give these retained costs.

| Sold (kg) | Good return | Damaged return | Retained cost |
| ---: | ---: | ---: | ---: |
| 1 | 0.50 | 0 | ₹0.50 |
| 0.50 | 0.25 | 0 | ₹0.26 |
| 1 | 0.50 | 0.25 | ₹0.50 |
| 1 | 0 | 1 | ₹1.01 |
| 1 | 1 | 0 | ₹0.00 |

The first three failed before the fix. The first previously reported ₹0.51 and the second ₹0.25. The correction works in both directions. The last two guard full damage and full restock. Recomputed analytics for past sales can change. Stored invoices, credits, taxes, payments and close snapshots were untouched.

An additional one-off check compared the compiled Analytics function against integer arithmetic in 1,280 cases. For a unit price P in paise and quantity Q in thousandths, the independent reference used floor((P x Q + 500) / 1000) separately for the original and good quantities. All retained costs and net units matched. This check is separate from the automated test count.

## Read-only business reconciliation

The check used one read-only repeatable-read transaction on localhost. Business numbers below are anonymous sequence numbers ordered by database ID. Archived products were included for quantity comparisons. Current value uses active stock multiplied by current purchase price, rounded per SKU.

| Business | Products | Ledger stock | Current value | Current less ledger | Opening at current prices | Other movements at current prices |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 21 | −₹1,496 | ₹15,890 | ₹17,386 | ₹17,506 | −₹120 |
| 2 | 0 | ₹0 | ₹0 | ₹0 | ₹0 | ₹0 |
| 3 | 6 | −₹750 | ₹2,088 | ₹2,838 | ₹2,988 | −₹150 |

All 27 product quantities matched summed movement deltas. Customer receivables, supplier payables, customer advances and exchange clearing reconciled in all three businesses. The two differences total ₹20,224. Opening movements plus other non-sale movements at current prices explain that arithmetic. Movement reason labels were used for grouping. They do not establish the original costs or the correct accounts.

**Owner review required.** Obtain opening stock records and dated adjustment documents for each business. Verify historical unit costs and reasons. Record only supported opening entries or adjustments in the appropriate business and period, then run Accounting → Reconciliation again. Do not post the table totals as a combined correction.

## Access, validation and transaction review

Reviewed active sessions, logout, staff disabling and password reset, pending invitation removal, active business membership, role checks, product and expense inputs, sales, purchases, returns, journals and drawer controls. The existing suites cover cross-business rejection, staff permissions, session invalidation, duplicate requests, constrained stock changes, transaction rollback and concurrent operations. Passing the tested cases does not establish exhaustive authorization or input coverage.

## Verification scope

- Local full-stack checks used fresh PostgreSQL fixtures and synthetic users. The production build was served by Express. No public traffic or external mail was sent.
- Browser matrix covered Chrome, Edge, Firefox and Playwright WebKit. Landing checks used English, Hindi and Gujarati. The dashboard, settings, billing, analytics, insights, expenses, accounting, drawer, inventory, customers, suppliers and purchases were checked for document overflow at 320, 375, 768, 1024 and 1440 pixels. These are emulated viewports.
- The final inventory accessibility changes were checked separately against the built frontend with fixture API responses on all four engines. At 320 px both scroll regions accepted focus and ArrowRight moved each around 40 px. The document stayed 320 px wide.
- [Firefox dashboard](phase-19-evidence/firefox-dashboard-1440.png) · [WebKit billing](phase-19-evidence/webkit-sales-320.png) · [WebKit cash closing](phase-19-evidence/webkit-galla-375.png)

## Results

| Verification | Result |
| --- | --- |
| Frontend lint, TypeScript, tests and build | Passed, 59 tests |
| Backend lint, TypeScript, tests and build | Passed, 25 unit tests |
| PostgreSQL integration | 12 passed on each of two fresh databases with 18 migrations, including the repricing and previous-day invoice cases |
| Loopback transport | TLS health endpoint, HSTS and both SMTPS messages verified |
| Disposable restore | 28 tables and constraints verified |
| Browser runs | Chrome, Edge, Firefox and WebKit passed |
| Total distinct automated tests | 96, counting the repeated integration suite once |

### Performance

The load fixture inserted 5,000 prior-year invoices across 1,000 products. Four manager sessions submitted 64 annual analytics reads over roughly one minute. Each response was checked for ₹100,000 revenue, ₹65,000 gross profit and 1,000 ranking entries.

| Local run | Duration | Median | 95th percentile | Maximum | Single current drawer read |
| --- | ---: | ---: | ---: | ---: | ---: |
| Before sharing analytics line calculations | 62 s | 1,713 ms | 3,537 ms | 4,007 ms | 58 ms |
| After sharing calculations | 61 s | 470 ms | 1,227 ms | 1,414 ms | 47 ms |
| Final rounding rerun | 61 s | 1,055 ms | 1,271 ms | 1,284 ms | 30 ms |

A separate set of 20 concurrent reads on the 1,000-product fixture took 111 to 315 ms each. The first and final runs overlapped other local test work. Hardware contention and warm caches may affect timings. This is a limited comparison, not a controlled speedup measurement or capacity guarantee. All drawer reads returned the expected ₹120. Neither timing measures the old full-history drawer implementation.

## Remaining risks and decisions

1. The two inventory differences require documentary evidence. No balances have been changed.
2. The pg overlapping-query deprecation warning was traced through Prisma's PostgreSQL adapter and query interpreter. Keep it visible and retest before updating to pg 9.
3. Real-device testing, independent accessibility and translation review, sustained mixed reads and writes, production TLS and deliverability, distributed rate limiting and restoring a real business backup remain unverified. Do not infer production readiness from these checks.
