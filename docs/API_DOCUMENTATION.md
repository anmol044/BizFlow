# Phase 2 API
See backend/src/openapi.json for the route contract. All routes below are under /api/v1. Send JSON and an Origin equal to APP_ORIGIN for every write. Retain both cookies and include credentials in browser requests.

1. POST /auth/register with name, email and password. POST /auth/login with email and password. GET /auth/me returns the signed-in profile.
2. POST /businesses with name and optional phone, address and gstin. GET /businesses accepts page, limit, q and sort. GET /businesses/{id} includes settings and role. PATCH updates the profile and optional locale.
3. POST /businesses/{id}/invitations with email and role. Sign in as the invited email and POST /auth/accept-invitation with token. GET /businesses/{id}/members lists members. PATCH or DELETE /businesses/{id}/members/{userId} changes role or removes a non-owner.
4. POST /auth/refresh to rotate cookies. POST /auth/logout to revoke sessions identified by a verified access cookie or current refresh digest and clear both cookies. Member removal also invalidates pending invitations for the same business and email.
5. POST /auth/forgot-password with email. POST /auth/reset-password with token and password. Missing email configuration returns 503.
6. GET /health checks process availability. GET /ready checks Business table access.

Errors include error.code. Expect 400 for validation, 401 for invalid sessions, 403 for denied permissions or origins, 404 for hidden businesses, 409 for conflicts and 429 for rate limits.

## Phase 3 catalog
Authenticated active members can GET /businesses/{id}/inventory/categories and /businesses/{id}/inventory/products under /api/v1. Products accepts q (name, SKU or barcode), categoryId and page starting at 1. Returns total and items, 25 per page. Archived products are excluded.

## Inventory writes
Use /api/v1/businesses/{id}/inventory and the OpenAPI contract. Owners and managers can POST /categories and PATCH /categories/{item} with name. POST /products accepts name, sku, barcode (empty string if absent), category (name), unit, purchasePrice, sellingPrice, stock and minimum. Supply exact decimal strings. PATCH /products/{item} replaces all fields except unit and stock. POST /import accepts an array of 1–25 create payloads.
POST /products/{item}/adjust accepts delta and reason. GET /products/{item}/history lists movements newest first, 25 per page. POST /products/{item}/archive requires zero stock. GET /products supports status active, low, out and archived and includes business-wide active alert counts. Employees receive no purchasePrice field.

## Billing
Under /api/v1/businesses/{id}/invoices use GET with q and page (20 rows), POST to issue, GET /{invoiceId} for detail, GET /{invoiceId}/pdf for the PDF, POST /{invoiceId}/payments to collect and POST /{invoiceId}/cancel with reason. See OpenAPI for fields.
Use decimal strings, a UUID requestId for each new sale or receipt, and the same ID and identical payload for retries. Each of 1–50 unique lines includes productId, quantity, expected price and optional discount and taxRate. Invoice method is CASH, CARD, UPI or CREDIT with paid of zero for credit. Later receipts have a positive amount and non-credit method. Conflicts return 409. A reused sale request returns the existing invoice. Duplicate submissions with different IDs are distinct transactions.
GET /businesses/{id}/invoices accepts scope=all (default), named (nonempty customer name), outstanding (uncancelled invoice with paid below total), overdue, paid, partial, credit or cancelled. Paid includes zero-total invoices. Partial requires a positive payment below total. Credit requires zero paid and a positive total. All three exclude cancellations. Search and pagination apply within that scope.

## Business operations
Routes below use /api/v1/businesses/{id}/operations. Refer to the OpenAPI contract for payload fields. Use decimal strings for money and quantities and YYYY-MM-DD for dates.

- GET and POST /customers list and create profiles. PATCH /customers/{record} updates one. GET /customers/{record}/ledger returns invoices, signed entries, balance and overdue amounts. POST /match/{record} links the invoice ID in the path to customerId and accepts a nullable dueDate. Existing links cannot be reassigned.
- Invoice creation accepts optional customerId and dueDate. The invoices list supports scope=overdue.
- GET and POST /suppliers list and create suppliers. PATCH /suppliers/{record} updates details.
- GET /purchases supports supplierId and page, 20 per page. POST /purchases opens an order. POST /purchases/{record}/receive records the full delivery and supplier invoice in a single transaction.
- POST /expenses requires a unique requestId, date, description, category, method and positive amount. GET /expenses requires month=YYYY-MM and supports page. Totals cover the entire month independent of the 25-row page.
GET /businesses/{id}/activity under /api/v1 requires active membership. Optional days accepts 30, 60 or 90. Returns seven India calendar days of active and cancelled invoice counts grouped by issue date, outstanding and overdue counts, stock distribution, category counts, and prioritized actions. No purchase costs or profit figures are returned.
GET /api/v1/businesses/{id}/analytics requires an owner or manager. Activity exposes financialAccess for display. Optional period accepts day, week, month (default) or year. Date parameter date accepts YYYY-MM-DD from 1900 through today IST. Optional margin accepts 0–100 (default 15), days accepts 30 (default), 60 or 90. Returns generatedAt, inclusive from and through, summary, series, ranking, categories, loss, damage, credit, overdue, valuation, tied, forecasts, health, scores and notes. Monetary values are decimal INR strings. Invalid filters return 400, employees 403 and nonmembers 404.


## Phase 9 - Dedicated staff accounts
POST /api/v1/auth/login accepts either {email, password} or {username, password}. Staff usernames are globally unique, lowercase after normalization, 3-32 ASCII characters. Start with a letter or digit, then letters, digits, dots, underscores or hyphens. Existing email sign-in is unchanged.

Owner-only routes under /api/v1/businesses/{id} require an active session and matching Origin.
- POST /staff with {name, username, password, role} creates an EMPLOYEE or MANAGER and returns 201 with id, name and username. Duplicate usernames return 409.
- PATCH /staff/{userId} accepts exactly one of {disabled: boolean} or {password: string}. Returns 200, 403 for non-owners or 404 for an inaccessible target.
- GET /members includes user.username and user.disabledAt. Staff have null email. Existing role changes and removal use /members/{userId}.


## Phase 10 - Advanced inventory
GET /api/v1/businesses/{id}/inventory/products accepts barcode for exact matching. Pass a string to preserve initial zeros. Search with q still matches partial names, SKUs and codes. Existing membership restrictions and employee cost redaction apply.

Create and import accept kind (STANDARD by default, PACKAGED or LOOSE). A packaged SKU requires unit pack and packLabel of 1-40 characters. Use whole packs for opening stock, minimum, adjustments, orders and sales. For loose items use kg or L and up to three decimal places. Standard items retain their existing rules. Type, pack label and unit stay fixed after creation to preserve history.

Optional create, import and edit fields include mrp (INR string), gstRate (0-100 as a string with up to two decimals) and gstInclusive (boolean or true/false string, default true). Clear a price preview or rate with null or an empty string. These fields do not alter invoice lines. The updated CSV template includes the five retail columns. Original nine-column files remain supported.


## Phase 11 - Retail POS
Use /api/v1/businesses/{id}/invoices for checkout. The original single-payment payload is still supported. Any new outstanding balance now requires an active customerId belonging to the same business, including legacy requests. A customer name alone cannot create new credit. Existing unlinked invoices can still be matched.

For POS checkout replace method and paid with tender, for example {"cash":"200.00","upi":"60.00","card":"20.00"}. Send all three nonnegative decimal strings, using "0" for unused methods. Do not send card numbers or payment credentials. Use zero across all methods for full Udhaar. The server calculates the invoice total using current product prices and the submitted invoice tax rates. UPI plus card cannot exceed total. Applied cash is the lesser of tendered cash and the remaining amount. Change is the difference between tendered and applied cash. Only applied amounts create payment rows. Invoice responses include cashTendered (optional on older records) and cashChange.

Under the same invoices path, POST /parked with requestId, lines and optional customer, customerId and dueDate. Never include tender. GET /parked lists this cashier's drafts. GET /parked/{billId} returns current products, a priceChanged flag per line and revision. Reuse that requestId and revision for re-parking or issuing with tender. DELETE /parked/{billId} accepts {"revision":1} for the current revision. Reopen the list after stale-version conflicts. Issuing the same request with the same cashier and unchanged payload returns the original invoice. Never substitute a new request ID after a timeout without checking history.


## Phase 12 - Advanced receipts
GET /api/v1/businesses/{id}/invoices/{invoiceId}/pdf supports format=A4 (default), format=58 and format=80. The latter values are roll widths in millimetres. Unknown formats return 400. The existing membership and invoice ownership checks apply. Invoice detail includes amountWords derived from the original total, sellerPhone, sellerGstin, receiptTagline and receiptFooter.

PATCH /api/v1/businesses/{id} accepts owner-managed receiptTagline (up to 80 characters), receiptFooter (up to 180), phone and gstin. Use null to clear the phone or GSTIN. Empty strings clear tagline and footer. Branding applies to future sales. No message delivery service or external payment link is configured.


## Phase 13 - Supplier document search
GET /api/v1/businesses/{id}/operations/purchases accepts q (optional, up to 80 characters). It matches a literal substring of the supplier invoice number or order reference, ignoring case. Combine it with supplierId and page. Page size is 20. Owner and manager access only.


## Phase 13 — Customer credit and supplier accounts

Owner and manager routes under /api/v1/businesses/{id}/operations. Use decimal INR strings with up to two fractional digits and ISO calendar dates.

- POST customers/{record}/collections accepts requestId (UUID), amount and method (CASH, UPI, CARD or STORE_CREDIT). Returns the batch with invoice allocations and signed creditDelta. GET customers/{record}/ledger includes collections and storeCredit separately from balance.
- POST purchases accepts an optional receipt object for immediate receipt. POST purchases/{record}/receive takes this object directly. Include invoice, invoiceDate, optional dueDate, freight and payment with cash, upi and card amounts. Missing split values default to zero. A pending order creates no payable.
- GET suppliers/{record}/ledger returns balance and received rows including payableTotal, paid, due and payments. A null due indicates unverified history. GET purchases accepts page, supplierId and literal q for invoice/reference.
- POST purchases/{record}/payments takes requestId (UUID) and cash, upi and card fields with a positive combined amount. For standalone postings retry the identical payload and actor with the same UUID. Invalid input returns 400, employee access 403, unknown scoped account 404 and posting conflicts 409.


## Phase 14 — Returns and exchanges

Use /api/v1/businesses/{id}/invoices/{invoiceId} as the base. The list supports scope=requests for pending reviews and scope=returns for invoices with credit notes. Invoice detail adds originalTotal, remaining quantity per item, notes, exchangeSource and cancellation history. The top-level total and paid are net of credits and settlement adjustments. The original lines and payment records are preserved.

- POST returns/preview accepts reason, method (CASH, UPI or CARD), items and replacements. Each returned product needs productId, good and damaged quantities as decimal strings. Include zero for unused conditions. Replacements accept productId, quantity, price, optional discount and taxRate. Use an empty list for a plain return. Up to 50 unique products per list.
- POST returns adds the preview quote and a new requestId UUID to the identical draft. Preserve both on transport retries. Success returns a credit note. On a stale quote, refresh and preview again before confirming. Review amount, reduced, restored, applied, refund and collected. No external money transfer is performed.
- POST cancellations accepts a reason up to 200 characters. Success returns 201 with the request ID. POST cancellations/{requestId} accepts status APPROVED or REJECTED. Approval runs existing invoice cancellation in the decision transaction.
- Invalid payloads return 400. Posting or review without management permission returns 403. Unavailable scoped invoices return 404. Conflicting state, duplicate products, over-return, stale settlement and self-review return 409.


## Phase 15 — Advanced expense management

Paths below are relative to /api/v1/businesses/{id}/operations. All calls require current business membership. The API returns JSON.

- POST expense-requests submits a pending request. POST expenses records a posted entry for management. Both require requestId (UUID), category, description, positive INR amount as a decimal string with up to two decimal places, date (YYYY-MM-DD) and method (CASH, UPI, CARD, BANK). Optional subcategory and receipt (raw base64 JPEG or PNG, no data URL prefix). Direct posting also accepts cadence WEEKLY or MONTHLY. Duplicate request IDs within the same business conflict.
- GET expense-requests returns only the current submitter's entries. GET expenses returns business history to management. Required month YYYY-MM, optional day within month, categoryId, status, method, q and page. Text search treats wildcards literally. The response includes 25 rows per page, matching count, posted totals by day and category, cash, digital, pending count across months and firstPending month. Management may add export=csv to retrieve all filtered rows as JSON for client CSV download. Above 10,000 matching rows, narrow the filters.
- GET expense-requests/{expenseId}/receipt for the submitter or GET expenses/{expenseId}/receipt for management returns image as a JPEG data URL. Receipt bytes are omitted from ordinary reports.
- POST expenses/{expenseId}/decision accepts status POSTED or REJECTED on pending requests. REJECTED requires reason. Only owners can submit status VOID with reason for posted entries.
- GET expenses/recurring lists active templates. POST expenses/{expenseId}/schedule accepts action CONFIRM or STOP and due matching the displayed nextDate in YYYY-MM-DD. Future confirmations are refused.
- Invalid input returns 400. Permission denial returns 403, inaccessible receipts return 404, invalid state or stale decisions return 409 and oversized JSON returns 413.


## Phase 16 — Advanced accounting

Base path /api/v1/businesses/{id}/accounting. Existing session, origin and business checks apply. Managers and owners can read. Only owners can post.

- GET ?month=YYYY-MM returns the selected report, owner permission, period history, closed flag, changed flag, version and source digest. The report contains journal lines, account opening and closing balances, statements, ratios, operational checks, customer and supplier rows, warnings and manual journal history. Closed months return their snapshot with a current change indicator.
- POST /journal requires a UUID requestId, date (YYYY-MM-DD through today IST), memo and kind. OPENING and ADJUSTMENT take 2–30 lines with distinct account keys from report.accounts, side DEBIT or CREDIT and a positive decimal amount string. OPENING excludes income and expense accounts. CAPITAL and DRAWINGS take account CASH or BANK and amount. REVERSAL takes reversalOf (original manual journal UUID), on or after the original date. Submitted journals return 201.
- POST /period requires month, action CLOSE or REOPEN, reason, version and digest from the reviewed GET response. Refresh after successful writes or conflicts. A close records the report at the time of review. A reopen is recorded separately.
- Invalid input returns 400. Role violations return 403, unknown or unrelated business and source records return 404, and duplicate submissions, stale versions, unbalanced postings, repeated reversals and closed period writes return 409.

## Phase 17 - Daily cash closing

GET /api/v1/businesses/{id}/galla?date=YYYY-MM-DD returns version and digest for the next write. Management receives the live ledger, changed flag and history newest first. For closed days display history[0].snapshot.report. Employees receive only current-day status and concurrency tokens. POST to the same path without query with action, date, version, digest and note (up to 400 characters). Include cash for OPEN, HANDOVER and CLOSE. Include signed upi and card only for CLOSE. Money uses decimal strings with at most two fractional digits. REOPEN requires a reason. A 409 requires refreshing the report and reviewing it before resubmission.

## Phase 19 period review

Accounting clients must use the current opaque digest from the monthly GET for a period action. The token includes the report date and reviewed valuation. A stale request returns 409. Refetch and review the report before submitting again. Current-month product cost changes flag a frozen snapshot as changed without replacing the snapshot.
