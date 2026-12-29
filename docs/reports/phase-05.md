# Phase 5 — Customers, suppliers and expenses

**Completed locally** · [All phase reports](README.md) · [Development log](../PROGRESS.md)

## What changed

Added customer profiles, matching of older invoices, due dates, credit ledgers, collections, supplier orders, full stock receipts, expense categories and monthly reporting.

## Verification at this milestone

Nine local migrations were current. The generated models were exercised in disposable PostgreSQL. Historical invoices were left unassigned.

| Test suite | Passed |
|---|---:|
| Frontend | 15 |
| Backend unit | 5 |
| PostgreSQL integration | 5 |
| **Recorded total** | **25** |

A dash means no count was recorded for this phase. Frontend and backend lint, type checking and builds passed.

## Limitations

Partial purchase receipts and returns were outside the delivered scope.

## How to review

Place a test order. Verify stock stays unchanged until receipt, then check the received balance and purchase cost.
