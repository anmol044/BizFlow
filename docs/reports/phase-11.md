# Phase 11 — Retail point of sale

**Completed locally** · [All phase reports](README.md) · [Development log](../PROGRESS.md)

## What changed

Added split Cash, UPI and Card payments, cash change, saved-customer Udhaar, private parked bills, repeat scans and payment reversals. F2 focuses barcode entry, / searches, F4 parks and F8 selects payment.

## Verification at this milestone

Twelve migrations were current. Selected values matched for 27 products, three sales and three payments. Tests verified stale drafts, duplicate retries, cross-shop isolation and cancellation. Chrome verified ₹81.70 change on ₹198.30 with ₹280 tendered.

| Test suite | Passed |
|---|---:|
| Frontend | 34 |
| Backend unit | 13 |
| PostgreSQL integration | 7 |
| **Recorded total** | **54** |

A dash means no count was recorded for this phase. Frontend and backend lint, type checking and builds passed.

## Limitations

Parked bills reserve no stock. Cashiers re-enter tender on resume. Bank settlement, physical scanners and live counter use remain unverified.

## How to review

In a test shop, park an invoice with F4. Resume it from an empty draft, review stock and prices, and check that only retained cash contributes to net paid.
