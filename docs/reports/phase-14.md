# Phase 14 — Advanced returns and exchanges

**Completed locally** · [Index](README.md) · [Progress](../PROGRESS.md) · Deployment paused

## What changed

The invoice draft now leads to a server-calculated preview and a confirmed posting. Owners and managers can issue partial or full credit notes, distinguish damaged from resaleable units, record refunds, and settle exchanges with a linked replacement invoice. Staff can submit a cancellation for review. Existing sales, supplier payables and customer collections remain in place.

## Counter walkthrough

1. Open invoice history and select an active sale. Choose Return or exchange. Quantities are limited to units still available after earlier returns. Select all as good for a full undamaged return, or divide quantities between good and damaged.
2. For an exchange, search the current shop's inventory, select replacement products and check quantity, discount and tax. Replacement discounts and tax default to zero. Enter the actual values before review.
3. Choose Cash, UPI or Card for the settlement difference and enter a reason. Review the credit, debt reduction, restored credit, exchange amount and amount to refund or collect. BizFlow records manual settlement. It does not initiate a transfer.
4. Confirm once. Reopen the invoice to inspect the numbered credit note and the linked replacement number. Use the Returns filter to find affected invoices. Original line details remain visible. The receipt and PDF show credit adjustments.
5. Staff can choose Request cancellation on an eligible sale. A different owner or manager opens the Requests filter, reviews the reason and approves or rejects it. Approval uses the existing cancellation workflow. A pending request blocks direct cancellation and return posting. Correct a linked replacement through a return.

## Financial behaviour

- Proportion the original discounted tax-inclusive line by cumulative quantity. Round to paise and subtract previous cumulative credit. Allocate credit tax using the cumulative gross fraction. Three equal returns of a ₹20.99 line produce ₹7.00, ₹6.99 and ₹7.00. The last return reconciles the original tax.
- Each credit note balances to due reduction plus restored store credit plus replacement offset plus manual refund. A replacement invoice is settled by its offset and any additional amount collected. Restored store credit stays on the account.
- In the isolated exchange test, the original ₹20 sale had ₹13 paid by card and ₹7 from store credit. The return restored ₹7, transferred ₹13 to the new ₹20 invoice and recorded ₹7 collected. The replacement had no remaining debt. The customer ledger showed ₹7 available credit.
- Only good quantities increment stock. Damaged quantities remain on the invoice and credit note and retain their cost in profit reporting. Replacement checkout deducts stock. Net units feed forecasting and inactivity checks. The original sale period is restated. Replacement revenue belongs to its own invoice date.
- A test with ₹40 net revenue included ₹14 of sold goods and ₹1.40 of unrecovered damage cost. The analytics endpoint reported ₹15.40 cost, ₹24.60 gross profit and ₹15 outstanding.

## Implementation and controls

- Frontend changes in History, ReturnDraft, AfterSale, ReceiptTools and shareReceipt cover review, confirmation, retry, request decisions and return history. Posting refreshes the affected query caches.
- Backend returns.ts locks the invoice, validates quantities and settlement, and checks the submitted preview. The transaction covers credit notes, stock movements, customer credit, the replacement sale and audit records. An identical retry reuses the result. A different payload cannot reuse the same posting ID. Billing prevents direct cancellation of affected invoices.
- Access checks use the current membership and business scope. Composite keys tie credit notes and cancellations to invoices in the same business. The database restricts pending requests and prevents self-review. See [API contracts](../API_DOCUMENTATION.md), [schema](../DATABASE_SCHEMA.md), [decisions](../DECISIONS.md) and [security](../SECURITY.md).

## Verification

| Check | Result |
|---|---|
| Frontend lint, type checking and production build | Passed |
| Frontend tests | 44 passed |
| Backend lint, type checking and build | Passed |
| Backend unit tests | 16 passed |
| Isolated PostgreSQL integration tests | 9 passed |
| Local Prisma status | 15 migrations, current |

Coverage includes duplicate retries, racing the last return quantity, cross-business denial, staff restrictions, approval, rejection, self-review refusal, stale payment and price changes, transaction rollback, PDF generation, store credit, cumulative rounding, analytics and customer balances. Frontend tests use a mocked API. A test variable initially shadowed the HTTP client import and was renamed before rerunning lint.

## Migration and data checks

Applied 202612230001_returns to local BizFlow only after isolated migration testing. The generated diff proposed dropping the existing reversal foreign key. The applied version keeps it. A pre-migration pg_dump archive named before-phase14-1798042078369.dump was created in the local BizFlow Backups folder. Its catalog was checked. Counts and sums for sales, payments, products, purchase totals, sale lines and customer collections matched after migration. No prior sale was marked as returned.

## Limitations

- No real payment processing, bank reconciliation, independent tax compliance review or standalone statutory credit-note certification. The PDF is an invoice with credit adjustments.
- Damage is tracked per line, without a separate disposal or supplier-claim workflow. Older sales without a packaged flag rely on the current product type.
- No live browser, physical device, printer, sustained-load or backup restoration test in this phase. Aggregate migration checks are not a row-by-row audit.
- PostgreSQL tests emitted a driver deprecation warning about overlapping queries on a client. Review before upgrading to pg 9. No deployment or production-readiness assessment.
