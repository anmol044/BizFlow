# Relational model
Businesses own products, customers, suppliers, invoices, purchases and expenses. Memberships connect users to businesses. Invoice lines reference products and preserve sale prices. Link payments to invoices and stock movements to source documents. The isolated test suite applies all nine migrations and checks tenant boundaries and transaction behavior.

## Phase 2 initial migration
Generated under backend/prisma/migrations. A composite primary key prevents duplicate memberships. Restrict deletes and use archivedAt to exclude inactive businesses.

```mermaid
erDiagram
  User ||--o{ BusinessMember : joins
  Business ||--o{ BusinessMember : has
  Business ||--o| BusinessSettings : configures
```
AuditLog references a required User actor and an optional Business. Business creation writes business.created in the same Prisma nested write as the owner and settings. The second migration is pending application.

## Authentication
User has many RefreshSession records and one optional reset digest and expiry. Business has many Invitation records with a unique business and email pair. Reissuing an invitation replaces its digest. The auth migration follows foundation and audit.
Phase 3 adds Category and Product. Normalized category names, product SKUs and populated barcodes are unique per business. The composite category reference enforces matching business IDs. Barcode values are text.
StockMovement references User and the business/product pair. PostgreSQL DECIMAL(14,2) stores INR. DECIMAL(15,3) stores balances, minimums and signed changes. An atomic conditional update guards against negative inventory. The ledger entry commits in the same transaction. No inventory API permits editing movement history.
Phase 4 adds Sale, SaleItem and Payment. Per-business locks serialize invoice numbering. Sale rows serialize payments and cancellation. Unique business/request pairs guard retries. Line snapshots retain unit, price, cost, discount and tax. Cancellation creates negative payment records linked to originals and positive stock movements, preserving historical records.
Phase 5 directory migration adds business-scoped Customer, Supplier and ExpenseCategory tables. Names need not uniquely identify people. Supplier lead time is expressed in days. No historical invoices have been automatically linked.

## Phase 5 operations
Sale optionally references Customer by business and ID while retaining the original name snapshot. The credit ledger is derived from sales, receipts, cancellations and reversal records. No editable balance or duplicate credit ledger is stored. Purchase references Supplier and contains PurchaseItem rows linked to Product. Business-scoped foreign keys prevent cross-business links. Order references are unique per business and invoice numbers per supplier and business. Expense references ExpenseCategory, with a unique request ID per business.


## Phase 9 - Dedicated staff accounts
Migration 202612220001_staff keeps existing IDs and email uniqueness. User has nullable email, unique nullable username, disabledAt and managedById referencing Business. A check constraint requires either email or a managed username. BusinessMember remains the authority for the role, and managedById bounds staff access to the originating shop. Removing a membership disables the user and reserves the username to preserve history.


## Phase 10 - Advanced inventory
202612220002_advanced_inventory adds ProductKind, packLabel, mrp, gstRate and gstInclusive to Product. The default STANDARD preserves prior behavior. PostgreSQL checks enforce product type, units, pack counts, minimums and preview bounds. Each size is an independent product with its own SKU, optional barcode, movements, pending purchases, sales and demand history. Catalog presets are client-side examples. Selecting one opens the existing editor and saving creates one product inside the active business. No automatic bulk creation or merging.


## Phase 11 - Retail POS
Migration 202612220003_pos adds Sale.cashTendered and Sale.cashChange in INR. Existing invoices keep their paid values. Each nonzero applied method has a separate Payment. Later collections remain separate. Reversals reference the individual original payments.

HeldBill stores a validated JSON draft, UUID request ID, revision, owner user ID, business ID and timestamps. The stored amount fields cover expected prices, line discounts and rates only. A parked bill has no financial or stock effect. Resuming reads current stock and prices without consuming the draft. Re-parking increments its revision. Discard or successful checkout clears the JSON and marks the draft closed. A closed ID cannot be reused. Checkout closes the draft in the same transaction as stock, numbering, payments and invoice creation.


## Phase 12 - Advanced receipts
Migration 202612220004_receipts adds nullable Business.receiptTagline and Business.receiptFooter. The checkout transaction copies the values, phone and GSTIN to nullable Sale fields along with the existing seller name and address. Old invoices keep their original seller data without backfilling new branding. Amounts in words are generated from the exact stored two-decimal total. No changes to prices, tax calculations, balances or stock.


## Phase 13 — Customer credit and supplier accounts

Migration 202612220005_accounts introduces CustomerCollection with immutable application-level allocation history and signed credit changes, and SupplierPayment with three monetary components. Both have tenant-scoped parent keys, actor references and unique request IDs per business. Purchase adds freight, dueDate and nullable payableTotal. PurchaseItem snapshots freightShare and landedCost. Payment permits STORE_CREDIT and preserves its reversal foreign key. No past payment statuses are inferred.


## Phase 14 — Returns and exchanges

Migration 202612230001_returns adds CreditNote and Cancellation, scoped to business and sale. A replacement links to another sale in that business. Unique request IDs protect posting retries. A partial unique index allows one pending cancellation per invoice. Database checks enforce independent reviewers, nonnegative balanced credit splits and damaged ≤ returned ≤ sold. Sale.originalTotal preserves the issued total on first return. SaleItem stores cumulative returned and damaged quantities and the packaged flag for new sales. The original Payment reversal foreign key is retained and EXCHANGE is allowed as a noncash payment method.


## Phase 15 — Advanced expense management

Migration 202612230002_expenses extends Expense. Existing entries default to POSTED. Earlier actor links are nullable. New entries record the authenticated submitter. Optional reviewer, voider, timestamps and reasons preserve review and void history. ExpenseCategory remains business-scoped. Subcategory is a label on the entry. Optional receipt bytes and hasReceipt are checked for consistency. Scheduled entries use cadence and nextDate. Each occurrence points to its source by businessId and templateId, unique per template and date. The existing business requestId constraint is retained.


## Phase 16 — Advanced accounting

Migration 202612230003_accounting adds Journal and PeriodAction. Journal stores signed decimal strings in a JSON array. Positive values are debits. The valid_journal constraint checks 2–30 nonzero lines, distinct accounts, two-place amounts and zero sum. API validation checks account membership. Unique business and request keys protect retries. A scoped self-reference and unique reversal key tie corrections to their original journal. PeriodAction records the month, actor, reason, action, source digest and business-wide version. A close stores a JSON snapshot. A reopen keeps earlier snapshots intact. Automatic journal lines are derived from source transactions on read and captured in period snapshots. There is no historical balance import.

## Phase 17 - Daily cash closing

Migration 202612240001_drawer adds DrawerAction. Restricted business and actor foreign keys, positive version and unique business/date/version protect daily history. The JSON snapshot holds the submitted total, applicable variances and expectations. CLOSE includes the full report. The service appends events and AuditLog entries together. There are no drawer edit or delete endpoints.
