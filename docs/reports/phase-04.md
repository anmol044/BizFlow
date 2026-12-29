# Phase 4 — Sales and billing

**Completed locally** · [All phase reports](README.md) · [Development log](../PROGRESS.md)

## What changed

Added invoice numbering, line discounts and taxes, payments, credit balances, invoice search, downloadable PDFs and cancellation. Stock changes commit with the invoice.

## Verification at this milestone

Seven migrations were current. A sample PDF was rendered and reviewed. Later regression tests covered duplicate submissions, concurrent stock deductions and reversals.

| Test suite | Passed |
|---|---:|
| Frontend | 11 |
| Backend unit | 5 |
| PostgreSQL integration | 4 |
| **Recorded total** | **20** |

A dash means no count was recorded for this phase. Frontend and backend lint, type checking and builds passed.

## Limitations

Payments are recorded manually. No GST compliance assessment was performed.

## How to review

In an isolated shop, issue a two-item invoice. Confirm both stock deductions, then cancel once and verify the reversal.
