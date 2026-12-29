# Phase 13 — Customer credit and supplier accounts

**Completed locally** · [Index](README.md) · [Progress](../PROGRESS.md) · Deployment paused

## Executive summary

BizFlow now tracks what customers owe, what credit they have available, and what the shop owes suppliers for verified receipts. Owners and managers can post collections and supplier payments. The local database is current through migration 14. No cloud resources were changed.

## Customer workflow

1. Open Customers and select Ledger. Review outstanding, overdue and store credit separately. Existing due dates and India calendar rules remain in use.
2. Choose Cash, UPI or Card and enter a collection. The screen previews any excess. The server allocates funds by creation time, then invoice ID, skipping settled and cancelled invoices.
3. A customer with no invoices can leave an advance. Choose Apply store credit later to settle open invoices. The amount cannot exceed either the credit or open debt.
4. Review allocation history by invoice. Cancellation reverses invoice payments and restores the store credit portion in the same transaction.
5. Expand Review WhatsApp reminder and check the draft before opening WhatsApp. The user chooses the recipient and sends manually. No automatic delivery or delivery tracking.

In the database test, ₹25.01 across two ₹20 invoices cleared the first and left ₹14.99. A further ₹25 created ₹10.01 credit. Two concurrent attempts to apply the full credit to another invoice yielded one success. Cancellation restored ₹10.01.

## Supplier workflow

1. Open Purchase orders, enter a reference, supplier, products, quantities and unit prices. Place a pending order or choose Receive wholesale invoice now. A pending order creates no liability.
2. At receipt enter the supplier invoice and date, optional due date, freight and any Cash, UPI and Card amounts. Empty amounts leave the balance payable. Receipt updates stock, costs, movements and the payable together.
3. In Suppliers choose View purchases or filter Purchase history by supplier. Review balances, expand invoices and record subsequent payments. Search matches literal invoice or order reference text within the selected business and supplier. Search filters the order list while the ledger shows the full supplier balance.
4. Prior receipts without a verified total remain visible and excluded from payments and balances.

Freight is distributed in integer paise proportional to rounded line values. Remaining paise go to the largest fractional remainders with ties resolved by product ID. Positive freight on zero merchandise value is rejected. Each landed unit cost equals original unit cost plus allocated freight divided by quantity, rounded half up to two decimals. The exact liability uses merchandise plus freight. For two units at ₹10 with ₹1.01 freight, unit cost becomes ₹10.51 while liability remains ₹21.01. Initial payments of ₹5 leave ₹16.01.

## Implementation and safeguards

- Accounts.tsx, Directory.tsx and Orders.tsx use the existing forms, INR helpers and query cache. Operations refresh relevant data after successful writes.
- accounts.ts handles postings and supplier balances. operations.ts reads customer invoices and credit history in one consistent snapshot. billing.ts restores credit. purchases.ts shares receipt logic across both workflows.
- Management middleware denies employee access to the new routes. Tenant-scoped queries and composite foreign keys protect account links. Customer and invoice row locks serialize allocations. Purchase locks serialize subsequent supplier payments. Matching request IDs replay standalone postings without duplicating them. Conflicting payloads are rejected.
- Actor IDs, timestamps, audit records and allocation details support reconciliation. The migration preserves the payment reversal foreign key that the generated diff proposed removing.
- See [API contracts](../API_DOCUMENTATION.md) and [database changes](../DATABASE_SCHEMA.md).

## Verification

| Check | Result |
|---|---|
| Frontend lint, typecheck and production build | Passed |
| Frontend Vitest | 40 passed in 11 files |
| Backend lint, typecheck and build | Passed |
| Backend unit tests | 15 passed in 4 files |
| Disposable PostgreSQL integration suite | 8 passed in 8 files |
| Local Prisma migration status | 14 migrations, up to date |

Coverage includes literal search, employee denial, cross-business reads and writes, malformed amounts, payment replay and conflicting IDs, concurrent credit use and supplier payments, cancellation restoration, overpayment rollback, freight rounding and legacy exclusion. UI tests cover advance previews, reminder links and supplier posting controls. The earlier search fixture was corrected to include a receipt date.

Before migration, pg_dump created before-phase13-1798040774231.dump under the local BizFlow Backups folder. pg_restore listed the archive catalog. After migration the counts and aggregate values for sales, paid amounts, products and stock, purchases and payments matched their pre-migration values. No historic purchase acquired a verified liability.

## Limitations and follow-up

The backup was not restored in this run. Aggregate checks do not prove every row is identical. Browser layouts, physical devices, actual WhatsApp delivery and sustained loads were not tested. Full ledger histories load together and may need pagination for large accounts. Review earlier supplier invoices against source documents separately. Rounded unit costs can differ from exact line totals when multiplied back. These checks establish local functionality only. Deployment remains paused. Returns and exchanges remain outside this phase.
