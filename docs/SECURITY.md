# Phase 2 security
Use bcrypt cost 12 with 12 or more characters and a 72-byte maximum. HS256 access JWTs expire after ten minutes and require an active database session. Refresh cookies rotate on use within an absolute seven-day session. Both cookies are HttpOnly and SameSite Strict. HTTPS enables Secure. Production requires an HTTPS app origin. Writes require a matching Origin. Rate limits are per process.
Reset tokens expire after 15 minutes and invitation tokens after 24 hours. Store only SHA-256 digests of random opaque tokens. Successful password resets revoke all sessions. The client reads emailed tokens from URL fragments. SMTP must be configured for delivery.
Active membership is checked per request. Employees can read the business profile. Managers can also read the roster. Only owners update profiles, invite, change or remove non-owners. Platform admin is a reserved account flag with no implicit tenant bypass.
Keep credentials outside source control. Back up with pg_dump -Fc and test pg_restore --exit-on-error against a separate empty database. Verify row counts and constraints before relying on backups.
Inventory management and purchase prices are restricted to owners and managers. Employees can view product metadata, selling prices and stock. Movement reasons, actor history, imports and adjustments require management access.
Phase 4 requires active membership for invoices and collections. Only owners and managers may cancel. Cost snapshots remain server-side. Payment methods represent manual records. No card data is needed.
Phase 5 applies active membership checks first. Employees can list and create customer profiles and use existing invoice collection routes. The rest of the operations API requires an owner or manager. Contact records and purchase costs remain business-scoped.

## Phase 7 defensive review
Reviewed server configuration, cookie and origin handling, session checks, tenant membership and reporting permissions. Production startup requires HTTPS origin. The authenticated API sets no-store and checks write origins. The integration suite exercises a single session across employee, manager and removed membership states. Password reset and logout tests verify session revocation. Frontend visibility alone is insufficient for authorization.

Scope limits include local HTTP with synthetic accounts, in-memory delivery and one API process. HTTPS termination, actual mail delivery, distributed rate limiting, production backup access and retention were not evaluated. Rate limits remain process-local. No production security settings changed.
The HTTPS-origin integration test verifies Secure, HttpOnly and SameSite Strict on both session cookies, rejects a mismatched origin on logout and checks no-store on the surviving authenticated session. This exercises Express locally without a deployed TLS endpoint.

## Approved session and membership changes
Removal invalidates unaccepted invitations matching the removed member's email and business by rotating their digest and expiring them in the membership transaction. A later intentional invitation creates a new token. Logout verifies access JWT issuer, audience, signature and expiry before using the session and user IDs. It also matches a current refresh digest. Revocation and audit records commit together. When neither credential can identify a session, the browser cookies are cleared but the server cannot determine which session to revoke.

Prisma 7.10.1 uses @prisma/adapter-pg for server, seed and tests. The @prisma/config-only Effect override is 3.22.6. Retest and remove this override when the upstream dependency resolves to a patched version. Validate database certificate trust and pool settings against the deployment target before rollout.


## Phase 9 - Dedicated staff accounts
Only owners can create, reset or suspend their own business's dedicated staff. Email accounts retain email recovery. Dedicated users cannot accept invitations or create businesses. Password reset, disabling and removal revoke sessions transactionally and record actor, target and business. Enabling never restores old sessions. Owners provide passwords privately. There is no automatic first-login password change. Use disable for temporary leave. Removal keeps the username reserved.


## Phase 11 - Retail POS
All parked-bill access requires active membership and matches both business and authenticated cashier. Even another owner cannot resume a cashier's private draft. IDs alone do not grant access. No purchase costs are returned on resume. The POS records payments manually. It does not initiate UPI transfers, charge a card, confirm settlement with a bank or send a refund.


## Phase 12 - Advanced receipts
Receipt sharing is initiated by the cashier. Opening WhatsApp passes the displayed summary in a URL to WhatsApp, where the user chooses a recipient and sends manually. Use only with permission. The text includes shop name, invoice number, date, product information and balances. It excludes the customer name, contact fields, credentials, internal identifiers, private PDF paths and cancellation reasons. The text can remain in browser history or on the clipboard. Long lists are shortened with an explicit omitted item count. Use the downloaded PDF when a complete document is needed.


## Phase 14 — Returns and exchanges

Active business members can request cancellation. Only owners and managers can preview or post returns and decide requests. The requester cannot decide their own request. Review and posting use tenant-scoped row locks. The server recomputes all values, validates prices and quantities, and checks the preview against current state. Request IDs are scoped to the business and checked against actor, payload and invoice on replay. External refunds and payments require separate confirmation outside BizFlow.


## Phase 15 — Advanced expense management

The personal request router checks business and submitter. The existing management guard protects business reports, export, decisions and schedules. Approval rejects the submitting actor. State transitions and audit writes share one transaction. Only an owner can void with a reason. Receipt upload is limited to authenticated expense creation. Sharp validates JPEG/PNG input, rejects inputs over 1 MiB or 16 million pixels, resizes to fit 1600 by 1600, strips metadata and encodes JPEG. The resulting image is limited to 1 MiB and stored in PostgreSQL. Only the submitter and business management can retrieve it. No public URL or external storage provider. Backups include private images. Restrict access accordingly. CSV export quotes fields and escapes spreadsheet formula prefixes.


## Phase 16 — Advanced accounting

Accounting requires active membership and owner or manager access. Managers have read/export access. Only owners can post journals and close or reopen periods. Business-scoped queries, composite reversal references, unique request keys and serializable write transactions protect postings. The API offers no manual journal update or delete route. Audit rows accompany owner changes. A closed month blocks manual postings dated in that month. Operational transactions continue, and source differences are flagged on refresh. A report digest detects changed source data. It does not authenticate the database independently. Exports contain sensitive financial and contact details. They remain subject to the user's local file access controls.

## Phase 17 - Daily cash closing

Employees may submit a current IST day handover with a note and cannot read drawer history, expected totals or differences. Owners and managers can confirm or correct opening floats and close days. Only owners reopen. Writes check membership through the business router, serializable state, source digest and version. Closed days reject other drawer actions. A drawer close does not lock invoices or accounting months.

## Phase 19 dependency review

The approved Prisma override pins mysql2 to 3.27.0 while Prisma remains on 7.10.1. Full and production-only backend audits returned zero findings after installation. Reassess the override on the next Prisma upgrade. The extra browser test harness uses a temporary loopback certificate. Its test-only browser contexts permit the self-signed fixture. Application security settings are unchanged.
