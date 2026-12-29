# Phase 3 — Inventory and stock history

**Completed locally** · [All phase reports](README.md) · [Development log](../PROGRESS.md)

## What changed

Added product and category management, SKU and barcode search, low-stock filters, opening balances, adjustments, history, archiving and CSV tools.

## Verification at this milestone

Six migrations were current. Tests covered simultaneous stock withdrawals, rollback of invalid batches, decimal precision and cost visibility.

| Test suite | Passed |
|---|---:|
| Frontend | 8 |
| Backend unit | 5 |
| PostgreSQL integration | 3 |
| **Recorded total** | **16** |

A dash means no count was recorded for this phase. Frontend and backend lint, type checking and builds passed.

## Limitations

Imports were limited to 25 rows and 100 KB. Paginated exports can span stock changes.

## How to review

Add a test SKU with two units and a minimum of one. Reduce it by one and compare the low-stock filter with movement history.
