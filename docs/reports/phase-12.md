# Phase 12 — Advanced receipts

**Completed locally** · [All phase reports](README.md) · [Development log](../PROGRESS.md)

## What changed

Added A4, 58 mm and 80 mm previews and PDFs, receipt-only printing, amount in Indian words, copyable summaries, WhatsApp drafts and owner-editable text branding. New invoices retain their original branding.

## Verification at this milestone

Thirteen local migrations were current. Selected values matched across 27 products, four invoices and five payments. Chrome checked all three formats at 320, 390 and 1302 pixels. PDF checks covered dimensions, long receipts, multi-page A4, access controls and invalid formats.

| Test suite | Passed |
|---|---:|
| Frontend | 37 |
| Backend unit | 14 |
| PostgreSQL integration | 7 |
| **Recorded total** | **58** |

A dash means no count was recorded for this phase. Frontend and backend lint, type checking and builds passed.

## Limitations

Physical printing, real WhatsApp delivery and restoring the latest backup remain unverified. The server PDF uses a Latin font. Branding supports text only. No messages were sent.

## How to review

Set a tagline in Settings → Receipt branding. Open Sales & Billing → Invoice history, choose a receipt size and check the print preview. For non-Latin text, inspect browser printing before customer use.
