# Verification
In frontend run npm run lint, npm run typecheck, npm test and npm run build. Manually check drawer keyboard behavior, chart tooltips, filters, empty results and table scrolling at 375, 768 and 1440 pixels. Later add Playwright billing flows and Supertest authorization and concurrency checks.
From backend run npm run generate, npm run lint, npm run typecheck, npm test and npm run build. Supertest requires localhost access. The current suite injects mock identity and Prisma methods.
Backend npm run test:integration requires TEST_DATABASE_URL for an isolated migrated PostgreSQL database named bizflow_test on 127.0.0.1. It inserts test-only records, simulates identity, and verifies real membership queries and audit persistence. Do not point it at shared data.
From backend run npm run test:isolated with PostgreSQL 17 tools on PATH. The runner starts a private cluster, deploys migrations, seeds a sample store, runs both integration suites and stops the cluster. Temporary data directories remain under the OS temp folder. Authentication tests capture messages in memory.
Billing tests exercise duplicate submissions, concurrent stock contention, stale prices, overpayment, partial collection, PDF response, cross-business reads, cancellation races and fractional line rounding. Integration data is isolated.
Operations tests cover same-name profiles, matching, overdue status, reversal reconciliation, denied employee access, duplicate receipts, cost snapshots, duplicate expenses and month boundaries. UI tests cover profile permissions, expense filtering and delivered-order actions.
Phase 6 checks cover IST boundaries, tax exclusion, cost rounding, demand history, pending cover, spoilage, idle stock and insight links. The isolated operations test checks role and tenant isolation, invalid filters, cancellation exclusion, historical costs after repricing, current valuation and supplier lead time.

## Phase 7 regression suite
Install both projects' locked dependencies and have Chrome and Edge plus PostgreSQL 17 tools available. In backend run npm run test:phase7. This extends test:isolated with a temporary production frontend build and a loopback Express server. Run through the npm script so the runner supplies fresh isolated database URLs. No live email or business account is needed.

Each browser registers an account, creates a business, loads an API-created product and issues a mobile cash invoice. It verifies remaining stock, gross profit, keyboard drawer dismissal and document width on Sales, Analytics and Insights at 375, 768 and 1440 CSS pixels. The suite checks empty product search, clearing search and chart tooltip visibility. Review full-page PNGs in the printed temporary directory for visual quality. Both browsers use Chromium. Four separately authenticated managers each read the 1,000-product report five times in parallel rounds. Analytics timings include local HTTP and response parsing. The large fixture grows the catalog only, with one sale and no purchase history.

The restore rehearsal uses pg_dump custom format and pg_restore into a new empty database in the temporary cluster. It compares public tables, counts, sorted row checksums and constraint definitions. The checksums detect accidental differences only. Temporary test data, archive and build output remain in the OS temp directory. Production restore procedures and retention policies are outside this test.

## Dashboard and Settings regression checks
Run npm run test:phase7 from backend. Chrome and Edge each receive an independent Express instance with unchanged rate limits. The browser flow includes account creation, invoice issue, search by product, payment status options, empty results, opening an invoice and returning to results, sales period changes and owner roster display. It measures document width on Dashboard, Settings, Sales, Analytics and Insights at 375, 768 and 1440 CSS pixels. Frontend component tests cover recovery requests and controls for all three roles. Billing integration tests combine product search with partial, paid, credit and cancelled filters.

## Security follow-up
From backend run npm run generate, npx prisma validate, npm run test:isolated, npm run test:phase7 and npm run test:transport. The transport test needs OpenSSL on PATH or the Git for Windows installation. It uses a short-lived loopback certificate and local mail sink. Its private key stays in memory. No external emails are sent.

To repeat the history exercise set BIZFLOW_LOAD=1 for test:phase7. The fixture adds 5,000 synthetic invoices across the prior calendar year and 1,000 products. Four managers make 16 rounds of annual reads spaced four seconds apart. Each response must reconcile revenue and historical gross profit. The suite waits for a fresh rate window after the short tests. Fixture rows are for reporting only and omit movement history. The ordinary suite uses Chrome and Edge. For a separate non-Chromium run install Playwright Firefox and WebKit with node node_modules/playwright-core/cli.js install firefox webkit and set BIZFLOW_EXTRA_ENGINES=1 for test:phase7 on a supported host. Clear the test flags after use.


## Phase 10 - Advanced inventory
Open Inventory as a manager. Expand Starter catalog, find Parle-G and pick two different sizes. Verify the SKU, label, MRP and GST examples against your own data. Enter purchase and selling prices and separate stock counts. Check the preview for INR 118 inclusive at 18 percent and INR 100 exclusive at 18 percent. Both should show INR 100 base, INR 18 tax and INR 118 total. Tax rounds to the nearest paise, ties up. Inclusive tax equals price times rate divided by (100 plus rate). Exclusive tax equals price times rate divided by 100. Check that invoice taxes remain independently entered.

Test a loose product with 0.250 kg and a barcode beginning with zero. Use Scan or enter barcode with a keyboard scanner that sends Enter. On a supported secure browser, optionally grant camera access, scan and confirm the lookup. Verify a user without management permissions cannot view costs. Export and reimport into a different test business. Check each SKU in stock history and analytics. Forecasts require sufficient sales history and a supplier lead time for the reorder threshold.


## Phase 11 - Retail POS
In Sales & Billing, use F2 to enter a barcode, / to focus product search, F4 to park and F8 to focus the payment selector. Park before collecting money. Open Parked bills with an empty cart, resume and review any price change. If a product is archived, restore availability before resuming or discard the draft and rebuild it. Test two tabs with the same parked ID. Only one revision can close. For an INR 198.30 bill record INR 200 cash, 60 UPI and 20 card. Verify INR 81.70 change, INR 118.30 cash retained, no customer balance and three payment entries. Test a partially paid sale with a saved profile and check its remaining due. Cancel in a test business and confirm each payment is reversed once and inventory restores once.


## Phase 12 - Advanced receipts
In Settings, edit the shop profile and receipt branding as an owner. Issue a sample sale and use Sales & Billing > Invoice history to compare the A4, 80 mm and 58 mm previews. Check the PDF, item totals, discount, tax, amount in words, cash change, due date and any reversals. Change the footer and reopen the invoice. Existing receipt branding should stay unchanged.

Print with matching paper, 100% scale and browser headers and footers off. For thermal rolls set margins to none and confirm feed length with the printer driver. Check long names and local language text before handing receipts to customers. Browser printing uses system fonts, while server PDFs use the bundled Latin font. Test Copy text and the WhatsApp draft with fictional data. Do not send without authorization.


## Phase 13 - Supplier search
Sign in as an owner or manager in a test shop. From Suppliers choose View purchases for a supplier with orders. Search by part of a reference and then by a received invoice number. Confirm that the supplier filter stays selected, clearing the search restores that supplier's orders and unmatched terms show an empty state. Try the same invoice number in another shop and check the results stay separate.
