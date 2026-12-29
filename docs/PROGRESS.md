# 15 December 2026
Phase 0 complete. Inspected empty project folders and references/dashboard-reference.webp.png. Preserved empty README.md and AGENTS.md directories with .original-folder suffixes. Created development instructions and project docs.

Phase 1 ready for review. Built dashboard, responsive navigation, placeholder routes, weekly summaries, sales report, category bubbles, sample health and inventory panels, transaction search, filtering, sorting and paging.

Windows Application Control blocked Vite 8's native Rolldown library. Vite 7.3.8 and Vitest 4.1.12 work with the installed Node 26.15.0. npm run lint, npm run typecheck, npm test (3 passed) and npm run build passed. Temporary Vite server returned HTTP 200 for /, /inventory, main.tsx, index.css and Report.tsx.

No browser visual review yet. Verify mobile navigation, chart hover and narrow table scrolling against the reference. All data is illustrative. No backend, authentication or persistent actions. Obtain Phase 1 approval before backend work.

# 16 December 2026
Phase 2 authorized and in progress. Added Express 5, TypeScript, Prisma 6, PostgreSQL Compose, initial migration, development fixture, business handlers, validation, rate limits and OpenAPI. Backend lint, typecheck, build and four mocked Supertest tests passed. Vite 7 pinned for Windows compatibility. Frontend unchanged.
Pending security approval for authentication, role policy and reset delivery. Standalone business endpoints return 503 until authentication is wired. No live migration, seed or database test yet. Docker and psql unavailable on PATH. Remaining work includes audit events, sessions, invitations, permissions and live isolation tests.

# 18 December 2026
PostgreSQL 17 accepts connections at localhost:5432. No existing databases were modified. Added GET /api/v1/ready, atomic business creation audit records, an AuditLog migration and a separate tenant integration suite. Both projects passed lint, type checking and builds. Five backend tests passed with mocked database calls and three frontend tests passed. Vitest worked with localhost access.
The PostgreSQL suite passed static checks only. Pending explicit security and isolated database approval. Authentication remains disabled and migrations have not been applied.

## 18 December 2026 — Phase 2 backend implemented
Supersedes earlier approval and testing notes. Approved auth and isolated testing. Implemented registration, login, refresh, logout, password recovery, invitation acceptance, roster and owner permissions, profile settings, audit records and OpenAPI. Added two browser link flows.
All three migrations and the seed ran in an isolated PostgreSQL 17 cluster. Two integration tests, five backend tests and three frontend tests passed. Both lint, typecheck and build pipelines passed. The temporary servers were stopped and their data folders retained. Existing databases unchanged.
Real SMTP delivery and browser link rendering remain unverified. Configure a persistent development database and private environment values before normal use. Dashboard remains sample-based. Review Phase 2 before inventory development.

## 18 December 2026 — Phase 3 started
Inventory now supports sign-in, registration, business selection and creation, logout, active catalog search by name/SKU/barcode, category filtering, paging and a CSV template and preview (25 rows). Added category and product metadata migrations and Papa Parse. Dashboard remains illustrative.
Both lint, typecheck and production builds passed. Six frontend, five backend and two PostgreSQL integration tests passed. All five migrations applied only in a temporary test cluster. Verified cross-tenant access and category linkage restrictions, search and archived business handling. No visual browser check or persistent migration yet.
Waiting on inventory write and cost visibility permissions and price/quantity precision. Remaining work includes product and category writes, archive, prices, ledger and stock adjustments, low-stock alerts, CSV persistence and catalog export.

## 18 December 2026 — Phase 3 implemented
Approved inventory roles and precision rules implemented. Product and category management, inventory alerts, opening balances, signed adjustments, history, archive, batch import and active catalog export are available on /inventory. The sample dashboard remains separate.
All six migrations verified in isolated PostgreSQL. Applied the three additive inventory migrations to local bizflow and confirmed Prisma reports up to date. Both lint, typecheck and build pipelines passed. Eight frontend tests, five backend tests and three PostgreSQL tests passed. Covered concurrent withdrawals, rollback, precision rejection, role checks, tenant boundaries and UI restrictions.
CSV import limit 25 rows and 100 KB. Active catalog export uses paginated reads. Browser layout and real browser file downloads have not been manually verified. Phase 4 not started.

## 18 December 2026 — Phase 4 started
/sales uses the active business and existing inventory API. Search by name, SKU or barcode, page through products and build an in-memory invoice draft. Quantities are checked in thousandths against the stock snapshot at selection. Leaving the page or switching businesses discards the draft. No invoices, stock deductions or payments are written.
Frontend lint, type checking, ten tests and production build passed. Tests include duplicate lines, out-of-stock items, exact fractional quantities, multi-item editing and read-only API calls. No browser review yet.
Pending financial and permission decisions for discounts, tax rounding, payment rules and cancellation. Next implement server-side recalculation, atomic and idempotent checkout, history, search, PDF export and reversals.

## 18 December 2026 — Phase 4 implemented
Approved calculation, payment and permission rules implemented. Added atomic checkout, per-business numbering, stock deductions, partial receipts, credit balances, invoice history and search, PDFKit downloads and cancellation reversals. Applied the additive billing migration locally. Prisma confirmed all seven migrations current. Test transactions ran only in temporary PostgreSQL.
Frontend 11, backend 5 and PostgreSQL 4 tests passed. Both lint, type checking and production builds passed. Rendered and visually reviewed a sample PDF using Poppler. No manual end-to-end browser checkout. PDF uses Latin characters and has no GST compliance review. No actual money transfers. Sample dashboard remains separate. Phase 5 not started.

## 19 December 2026 — Phase 5 started
The Customers route supports outstanding and named invoice searches, invoice details, payment history and recording through existing Phase 4 permissions. Same-name invoices stay separate. Added Customer, Supplier and ExpenseCategory tables to the schema and tested migration 008 in isolated PostgreSQL only. No customer matching or balance changes applied.
Frontend 12, backend 5 and integration 4 tests passed. Both lint, type checking and builds passed. Prisma validation passed. Prisma generate updated model code and types but Windows denied replacement of a byte-identical runtime DLL. Refreshed the generated schema copy and verified all three new models with isolated database writes. No manual browser review.
Pending user decisions on permissions, profile matching, due dates and purchase costing. Profile management, customer ledger, overdue tracking, supplier and order workflows, expenses and monthly reports remain open.

## 19 December 2026 — Phase 5 implemented
All proposed Phase 5 decisions approved. Implemented customer profiles and manual matching, due dates and overdue filters, ledger and collections, supplier profiles, order history and pricing, full purchase receipts, inventory cost updates, expense categories and monthly reporting. Applied the two additive Phase 5 migrations to local bizflow. All nine migrations current. Historical invoices left unassigned. No test records added to the main database.
Frontend 15, backend 5 and isolated PostgreSQL integration 5 tests passed. Both lint, type checks and builds passed. Prisma validation passed. Windows denied replacement of an identical Prisma engine DLL during generation. Verified hash equality, refreshed the generated schema copy and tested generated models against PostgreSQL. No manual browser walkthrough. No partial purchase receipts or returns. Phase 6 has not started.

## 19 December 2026 — Phase 6 started
Replaced sample dashboard routes with business-scoped dashboard, operational analytics and insights. Includes live invoice counts and history, overdue collections, stock availability, active products per category and configurable inactivity. Selection is cached in memory across navigation. No database migration required.
Frontend 18, backend 5 and isolated PostgreSQL integration 5 tests passed. Both lint, type checking and builds passed. No browser visual review yet.
Pending explicit approvals for financial reporting rules, role restrictions and forecasting defaults. Remaining work includes revenue, profit, valuation, margin and leakage analysis and demand forecasts. The gauge shows stock availability only.
## 19 December 2026 — Phase 6 completed
Approved financial reporting, permissions and forecasting implemented. Dashboard, analytics and insights include period trends, product and category performance, current credit and inventory, business health, prioritized leakage alerts and reorder forecasts. See DECISIONS.md for calculation rules. No schema changes or main database writes required.

Frontend and backend lint, typecheck and production builds passed. All 19 frontend tests, 9 backend unit tests and 5 isolated PostgreSQL integration tests passed. No manual browser walkthrough or large-catalog performance testing. Damage and expiry depend on adjustment descriptions and current costs. Forecasts and health scores are estimates. Historical inventory snapshots are unavailable.

## 19 December 2026 — Phase 7 local testing and security review
Added cross-layer rounding and discount tests, session authorization regression checks, Playwright Core with installed Chrome, catalog performance sampling and isolated backup recovery. See TESTING.md and SECURITY.md. No production logic, access rules or main database changes.

Frontend 19, backend 11 and isolated PostgreSQL integration 5 passed. Both projects passed lint, type checking and builds. Supertest required loopback access after sandbox EACCES. Browser billing, drawer and nine page-width checks passed. All 20 restored tables matched by count, row checksum and constraint definitions.

Ten sequential analytics reads per catalog measured 8 ms median (7–17) for one product and 36 ms (29–47) for 1,000. Reports return every forecast and process historical purchases, so response size and query work increase with catalog and history. Test concurrent traffic and longer sales histories before capacity planning. Chrome only, no manual visual review, no live infrastructure audit. Temporary synthetic fixtures retained. Phase 8 has not started.

## 19 December 2026 — Phase 7 completed
Frontend 19, backend 11 and isolated integration 5 passed. Lint, type checks and builds passed in both projects. Verified HTTPS-origin cookie flags, origin rejection and authenticated cache policy. Chrome and Edge passed mobile billing, search clearing, empty results, keyboard drawer control, tooltip visibility and 18 route and viewport combinations. Reviewed representative screenshots for mobile Sales, tablet Insights and desktop Analytics. PostgreSQL restore matched all 20 public tables, row checksums and constraints.

The 1,000-product fixture took a median 36 ms per sequential analytics request. Four signed-in managers made 20 successful reads with a 58 ms median and 36–66 ms range. This small local sample uses one sale and two Chromium browsers. It does not establish production capacity. No deployed infrastructure is configured here to verify TLS termination, email delivery or operational backups. No deployment or changes to the main database.

## 19 December 2026 — Application review
See [application review](APPLICATION_REVIEW.md). Fixed margin validation, exact chart tooltip amounts and stale financial sections after refresh errors. Expanded authentication, tenant, validation and financial rollback checks. Both lint, type checking and builds passed. Frontend 20, backend 11 and PostgreSQL integration 5 passed. Chrome and Edge passed 18 page-width checks and billing flows. Four concurrent managers completed 20 reads in 48–78 ms. All 20 restored tables matched.

Open risks include outstanding invitations after member removal, logout with missing or outdated refresh cookies and four high-severity npm entries in the Prisma chain. Security decisions await approval per AGENTS.md. No production readiness determination or live infrastructure validation.

## 19 December 2026 — Dashboard review and Phases 2–6 reconciliation
Compared the live UI with references/dashboard-reference.webp.png. Restored the two-column management dashboard, profile greeting, transaction search, sales cards, category bubbles, health gauge, inventory distribution and status filtering. Corrected mobile table clipping and excess spacing, removed redundant desktop branding, labelled the navigation dialog and added keyboard-accessible sales figures. Kept invoice-level rows so multi-item totals appear once. No fabricated growth percentages or prior health scores.

Phase 2 now exposes the existing recovery, profile and team APIs through sign-in and Settings. Verified existing Express, Prisma, nine migrations and seed in disposable PostgreSQL. Phase 3 retains SKU/category management, CSV, stock history, adjustments, filters and zero-stock archiving. Phase 4 adds server-side payment status filters and refreshes invoice lists after payment or cancellation. Tested concurrent billing, rounding, duplicate handling, PDFs and reversal. Phase 5 customer credit, supplier orders, receipts and expenses passed the integration suite. Phase 6 uses existing deterministic report and forecast calculations documented in DECISIONS.md.

Both projects passed lint, typecheck and production builds. Frontend 24, backend 11 and isolated PostgreSQL 5 tests passed. Chrome and Edge passed 30 route-width combinations including visible dashboard bars, the alternative table, transaction search, status filtering and invoice navigation. The first expanded Edge run timed out after the Chrome load test. Isolated Express instances per browser resolved the failure without changing rate limits. All 20 restored tables matched. No main database changes or deployment.

Limitations remain in APPLICATION_REVIEW.md. Pending invitation invalidation and logout fallback require the security decisions requested under AGENTS.md. Four npm audit entries in the Prisma chain remain open. Live SMTP, production infrastructure, other engines and real device accessibility have not been verified.

## 19 December 2026 — Security remediation and full local retest
Approved invitation invalidation and verified-session logout implemented. Upgraded Prisma, client and PostgreSQL adapter to 7.10.1 with scoped Effect 3.22.6 override. All three npm audits reported zero known findings. Prisma generation, validation, nine migrations, seed, both lint runs, type checks and builds passed. Frontend 24, backend 13 and isolated PostgreSQL 5 passed. Chrome and Edge passed 30 layout combinations and billing flows. Local TLS, HSTS, SMTPS, rate-limit checks and all 20 restored tables passed.

Sustained annual reporting passed 64 reads in 61 seconds with four managers and 5,000 fixture invoices. The harness waited for a fresh window after an initial 429. p95 was 618 ms. Firefox and WebKit could not launch on this host. Physical devices and deployed infrastructure remain unverified. No live database writes or deployment. See APPLICATION_REVIEW.md for evidence and limitations.

## Phase 8 started — local preview and release preparation
Switched frontend Rollup to the same WebAssembly version as the backend after Windows application control blocked the native module. Frontend lint, type checking, 24 tests and build passed. npm reported zero frontend findings. Backend build passed and all nine local migrations were current. Started the local compiled API and Vite preview. Verified Chrome sign-in, Analytics deep link and HTTP 200 database readiness. The preview uses the existing local database. No migration or seed was run.

Added Dockerfile.build and its build context allowlist plus deployment, rollback and pilot guidance. Docker unavailable locally, so container build remains unverified. Hosting, public origin, architecture approval and budget are pending. No public deployment, spending, external demo invitations or pilot outreach.


## Phase 9 - Dedicated staff accounts
Implemented owner-managed staff accounts in the main local checkout. Sign in with email or staff username. Open Settings > Team members > Add staff without email. Owners can reset passwords and disable or enable staff. Existing email invitation and recovery workflows remain separate. No deployment or hosting changes.

Frontend lint, type checking, 26 tests and production build passed. Backend lint, type checking, build and 13 unit tests passed. Sandbox blocked loopback initially. Rerun with local network access succeeded. Six isolated PostgreSQL integration tests passed, including role restrictions, username collisions, cross-business access, reset, disable, re-enable, removal, audit and revocation checks.

Created a local pg_dump backup and inspected its archive listing before applying 202612220001_staff to loopback bizflow. All ten migrations current. Counts before and after matched for users (2), memberships (2), businesses (2) and sales (3). No restore drill of this backup or physical-device verification. No automatic first-login password rotation. Removed usernames remain reserved. Restart any older local API process to load the new code.

### Phase 9 team layout correction
Removed fixed avatar sizing from disclosure headings. Staff creation and password reset expand with their text. Frontend lint, type checking, all 26 tests and production build passed. In headless Chrome with mock owner and staff data at 1302, 390 and 320 CSS pixels, both expanded headings cleared the forms by 18 px without horizontal text overflow, including a 32-character username. Physical devices were not tested. Deployment remains paused.

## Phase 10 - Advanced inventory
Implemented on the main local checkout. Deployment and hosting remain paused. Reused tester catalog data (77 packaged products, 226 sizes, 16 loose presets). Manual and catalog creation use the same stock ledger and per-SKU forecasting inputs. Exact barcode lookup preserves leading zeros. The optional camera uses browser BarcodeDetector where supported. Keyboard input is available without camera support. CSV import accepts both legacy and extended templates. GST previews use integer paise and editable examples. No changes to invoice tax calculation.

Frontend lint, type checking, 30 tests and production build passed. Backend lint, type checking, build, 13 unit tests and 6 isolated PostgreSQL integration tests passed. Extended stock coverage includes barcode isolation, hidden costs, fractional pack rejection across adjustments, purchases and sales, whole-pack deduction and 0.001 kg adjustments. Chrome with a mock inventory API verified a 50 g catalog preset, form validity and the INR 5 inclusive GST preview at widths 320, 390 and 1302 pixels with no dialog overflow.

Created a local pg_dump backup and inspected its archive listing before applying migration 202612220002_advanced_inventory. All 11 local migrations current. Compared all 26 pre-existing products by ID, stock, minimum, cost, selling price, category, unit and SKU before and after. Values matched. No catalog stock was seeded. Backup restoration, real barcode hardware, camera devices and long-term forecast accuracy remain unverified. Restart any older local backend process before using the new fields.

## Phase 11 - Retail POS in progress
Added exact barcode entry, keyboard scanner and supported camera input, repeat scan handling, whole-pack draft checks, quantity controls and shortcuts for barcode (F2), catalog search (/) and payment focus (F8). Invoice submission waits for pending barcode lookups. Deployment stays paused.

Frontend lint, type checking, 32 tests and production build passed. Local Chrome with mock product data verified a barcode entry, increment to two packs, INR 198.30 total and F8 payment focus at 320, 390 and 1302 CSS pixels without page overflow. Physical scanners and camera hardware remain unverified. No payment or database changes in this step. Split tenders, cash change, Udhaar rules and parked bill storage await the financial and security decision required by AGENTS.md.

## Phase 11 - Local retail POS completed
Added manual split cash, UPI and card tenders with automatic cash change, full and partial Udhaar restricted to saved customers, payment breakdown and change on receipts and PDF, and server-side parked drafts private to one shop and cashier. F4 parks or updates an invoice. Resuming refreshes prices and stock. Drafts reserve no inventory and store no tender. Payment entry starts fresh on resume. Revisions prevent stale saves or duplicate checkout. Closed draft contents are cleared.

Frontend lint, type checking, 34 tests and production build passed. Backend lint, type checking, build, 13 unit tests and 7 isolated PostgreSQL integration tests passed. Verified cross-shop and cashier isolation, price-change rejection, private drafts, stale versions, duplicate retries including archived customers, cash change, partial credit, PDF generation, stock rollback and cancellation of all payment components. Headless Chrome with mock product data checked two items totaling INR 198.30, split tender of INR 280 and change of INR 81.70 at 320, 390 and 1302 CSS pixels.

Backed up local bizflow with pg_dump and inspected the archive listing. Applied 202612220003_pos and confirmed all 12 migrations current. Compared stored stock, pricing and identifiers across 27 products, totals and payment state across 3 sales and amounts and methods across 3 payments. Checked values matched. No live payments, production changes or deployment. Physical scanner, camera, backup restoration and a live shop pilot remain unverified. Restart any old API and reload the local app before use.


## Phase 12 - Advanced receipts
Completed locally in the main checkout with deployment paused. Added A4 and 58/80 mm previews, receipt-only browser printing, downloadable PDFs in all three sizes, Indian amount words, owner-managed text branding with per-sale snapshots, and reviewed WhatsApp drafts plus copyable summaries. No external messages sent. Neither pricing nor tax computation changed.

Frontend lint, types, 37 tests and production build passed. Backend lint, types, build, 14 unit tests and 7 isolated database integration tests passed. Chrome with mock data checked all three formats and opened the share dialog at 320, 390 and 1302 CSS pixels without horizontal overflow. PDF checks covered paper dimensions, multi-page A4, long thermal strips, branding, tenant access and malformed format rejection. Inspected rendered 58 mm and 80 mm samples.

Backed up loopback bizflow with pg_dump, checked its listing and applied only 202612220004_receipts. All 13 migrations current. Selected stock, price, invoice and payment values matched before and after across 27 products, 4 invoices and 5 payments. No restore drill, physical printer test, real WhatsApp delivery or physical-device test. Server PDFs use the existing Latin font. Verify non-Latin glyphs using browser print. Text branding only, no image logo upload.


## Phase reports
[Report index for Phases 0 through 12](reports/README.md) and [Phase 12 report](reports/phase-12.md). Retrospective counts come from the phase records. Frontend lint, type checking, 37 tests and production build passed again during report preparation. Backend and PostgreSQL tests were not rerun for this documentation update. Deployment remains paused.


## Phase 13 - Started
[Phase 13 report](reports/phase-13.md). Added management-only supplier invoice and purchase order search, preserving supplier and shop boundaries. Frontend and backend lint, type checks and builds passed. 38 frontend tests, 14 backend unit tests and 7 isolated database tests passed after correcting a fixture. No local business data changes, browser walkthrough or deployment. Financial and access decisions remain pending.


## Phase 13 — Customer credit and supplier accounts

Completed locally after approval. [Detailed development report](reports/phase-13.md). Implemented oldest-first collections, advances, explicit credit use and restoration, reminder drafts, wholesale receipts, freight allocation, split payments and supplier ledgers. Both lint, type checks and builds passed. 40 frontend, 15 backend unit and 8 isolated PostgreSQL integration tests passed. Local backup catalog checked, migration 14 applied, Prisma current and historical aggregate checks unchanged. Legacy payables excluded. No backup restore, visual device walkthrough, external messaging or deployment. Phase 8 remains paused.

## Phase 14 — In progress

[Development report](reports/phase-14.md). Added local return and exchange drafts on active invoices, good and damaged counts, replacement search, quantity checks and editable review. Frontend lint, typecheck, 42 tests and production build passed. No backend changes, database migration, browser walkthrough or deployment. Drafts are temporary. Posting, credit notes, refunds, stock movements, exchanges, approvals and analytics await financial and permission approval under AGENTS.md.

## Phase 14 — Completed locally after approval

[Detailed development report](reports/phase-14.md). Completed partial and full returns, credit notes, good and damaged inventory, manual refunds, linked exchanges, staff cancellation requests, independent review, receipts, ledger and analytics updates. Both lint, type checks and builds passed. 44 frontend, 16 backend unit and 9 isolated PostgreSQL tests passed. Migration 15 applied locally after backup and catalog inspection. Historical count and sum checks matched. Driver deprecation warning observed. Browser, physical devices, printer, sustained load and backup restoration remain unverified. No deployment or live payment transfer.

## Phase 15 — Advanced expense management completed locally

[Detailed development report](reports/phase-15.md). Added scoped employee requests, independent approvals, owner-only audited voids, direct and reusable entry, subcategories, private JPEG/PNG attachments, confirmed weekly and monthly recurrence, posted-only profit calculations, filtered daily and monthly reports, and CSV export. Migration 16 applied after local backup and catalog check. Historical counts and aggregate values matched. Both lint, type checking and builds passed. 47 frontend, 16 backend unit and 10 isolated PostgreSQL integration tests passed. Chrome and Edge checked widths of 375, 768 and 1440 pixels. Disposable restore matched 25 tables after normalizing one equivalent SaleItem constraint grouping. The real backup was not restored. Two high npm findings remain in Prisma's mysql2 chain. A pg deprecation warning remains. Physical device, non-Chromium and sustained receipt-load testing remain open. Deployment paused.

## Phase 16 — Reporting started

[Detailed development report](reports/phase-16.md). Added the operating profit statement and period-specific CSV exports in Analytics using existing totals. Reviewed the sales, collection, exchange, purchase and expense records for reconciliation risks. Both lint, type checks and builds passed. 50 frontend, 16 backend unit and 10 isolated PostgreSQL tests passed. Chrome and Edge verified the downloaded ₹13.00 profit on a ₹20.00 sale costing ₹7.00, with layout checks at 375, 768 and 1440 pixels. Disposable restore matched 25 tables. No new financial postings, schema, permissions or changes to business data. Accounting rules and period controls await approval under AGENTS.md. Existing npm findings and pg warning remain. Deployment paused.

## Phase 16 — Completed locally after approval

[Detailed development report](reports/phase-16.md). Added 14 Accounting views, INR double-entry reporting, owner journals and reversals, period snapshots, reconciliation, 16 ratios and working capital. Applied migration 17 after backup catalog verification. Checked historical totals matched. Both local businesses showed inventory valuation differences. Receivables, payables, advances and exchange clearing reconciled. No corrective postings or closures made on live local data.

Both lint, type checks and builds passed. 52 frontend, 19 backend unit and 11 isolated PostgreSQL integration tests passed. Chrome and Edge verified 375, 768 and 1440 px layouts and ₹13 profit export. Disposable restore matched 27 tables and constraints. Real backup restore, sustained-load, physical device, Firefox, WebKit and independent accounting review remain open. Prior two high npm findings were not reassessed. The pg warning remains. Deployment paused.

## Phase 17 - Galla calculator implemented, closing controls pending

[Development report](reports/phase-17.md). Added /galla with integer paise denomination counting and reset. No persistence or financial postings. Drawer scope, reconciliation rules, staff access, closing and reopening require approval under AGENTS.md. Frontend and backend lint, type checking and builds passed. 54 frontend tests including two new count tests, 19 backend unit tests and 11 isolated PostgreSQL integration tests passed. Localhost tests were rerun outside the sandbox after connection denials. Chrome and Edge checked the calculator total, clear action and layouts at 375, 768 and 1440 pixels. The disposable restore verified 27 tables and constraints. The existing pg concurrent-query warning remains. No Firefox, WebKit or physical device verification. No migration applied to business data. Deployment paused.

## Phase 17 - Cash closing completed locally after approval

[Detailed development report](reports/phase-17.md). Added shared IST daily drawer, opening corrections, private staff handovers, cash and digital reconciliation, explained differences, daily reports and CSV, concurrent close protection, late activity warnings and audited owner reopening. No automatic journals. Migration 18 applied after backup catalog check. All 26 existing application table counts matched and DrawerAction was empty. Frontend and backend lint, type checking and builds passed. 54 frontend, 19 backend unit and 12 isolated PostgreSQL tests passed. Chrome and Edge verified the workflow and layouts at 375, 768 and 1440 pixels. Disposable restore matched 28 tables and constraints. Real backup restore, non-Chromium, physical devices and large histories unverified. Manual digital checks, prior inventory discrepancies, dependency findings and pg warning remain. Deployment paused.

## Phase 18 — Option D completed locally

[Detailed report](reports/phase-18.md). The public root now serves the trilingual sample shop, dashboard simulation, shop tour, calculator and FAQs. The existing workspace moved to /dashboard. No business data migration or deployment. Both lint, type checks and production builds passed. 58 frontend, 19 backend unit and 12 isolated PostgreSQL tests passed. Chrome and Edge exercised the demo, verified zero API requests before sign-in, switched all three languages at 320, 375, 768, 1024 and 1440 px, and checked sign-in, registration and the existing business workflows. Disposable restore verified 28 tables and constraints. Integration concurrency was capped at three workers after a timeout. The browser harness respects the existing rate-limit budget. Physical devices, non-Chromium browsers and independent linguistic review remain open. The pg warning remains. Deployment paused.

## Phase 19 — Audit and stabilization

[Detailed development report](reports/phase-19.md). Completed locally with deployment paused. Applied the scoped Prisma mysql2 3.27.0 override, fixed stale current-month valuation reviews, narrowed drawer queries, corrected demo quantities and improved inventory keyboard access. Analytics and Accounting now share half-up line costing. Subtract rounded cumulative good returns from rounded original cost and retain damaged cost. Three of five new cases failed before correction. All passed afterward, along with 1,280 separate integer-reference comparisons.

Both apps passed lint, type checking and production builds. All 96 distinct tests passed (59 frontend, 25 backend unit, 12 PostgreSQL integration). Both isolated runs applied 18 migrations and verified 28 restored tables and constraints. Chrome, Edge, Firefox, WebKit, loopback TLS, HSTS and two SMTPS messages passed. All three npm audits returned zero findings. Four managers completed 64 validated reads over 61 seconds against 5,000 invoices and 1,000 products, with p95 of 1,271 ms.

The earlier read-only review matched 27 stock quantities. Two valuation differences (₹17,386 and ₹2,838) require dated source documents. No balances were edited. The pg deprecation warning, real devices, independent accessibility and language review, sustained mixed traffic and live infrastructure remain open. No deployment or push.

## 29 December 2026 - GitHub snapshot
Frontend lint, type checking, 59 tests and production build passed. Backend checks were not repeated. Separate branch based on d409510 because GitHub main has six additional commits. Integration remains untested.
