# BizFlow Progress

This document tracks what BizFlow can do today, what is still left to do, and our step-by-step history — written in plain English.

---

## Where We Are Today (19 December 2026)

BizFlow is ready for a hands-on tryout in your web browser. All automatic checks passed on both the app and the behind-the-scenes server.

### What Each Person Sees

- **Shop Owner**
  - Sees the full shop menu: **Home**, **Billing**, **Invoices**, **Inventory**, **Purchases**, **Customers**, **Books**, and **Team**.
  - **Simple Home screen:** shows **Sales**, **Your Profit**, **Shop Expenses**, and **Cash Balance** in 4 clean cards, plus a pie-style chart (**Where Sales Went** / **Expense Split**) next to a short **Profit & Loss** summary.
  - **Cash Flow** and **Recent Expenses** stay neatly tucked away until you click to open them, and you can add a quick expense right from the Home screen.
  - **Needs Attention** flags low stock, overdue customer credit (Udhaar), supplier dues, and items without a cost price.
  - **Books** holds your full accounts: Balance Sheet (auto-checked to balance), Profit & Loss, **Store Ratios** (16 shop health numbers), Trial Balance, and Journal.

- **Manager**
  - Can run day-to-day operations: **Billing**, **Invoices**, **Inventory**, **Purchases & Suppliers**, **Customers**, and **Team**.
  - Sees an **Operations Home** with today's sales, bill count, expected cash box balance, low stock, pending Udhaar, and recent expenses.
  - **Cannot** see Profit, Loss, Store Ratios, Books, or Owner capital/drawings.

- **Staff**
  - Lands straight on **Billing** with a tiny 3-item menu: **Billing**, **My Bills Today**, and **Stock Check**.
  - Can make bills, search/add customers for Udhaar during billing, view and reprint only **their own bills from today**, and log small counter expenses (tea, delivery, supplies, maintenance, other).
  - **Stock Check** is view-only (shows available quantity, selling price, and GST label — no purchase cost and no edit buttons).
  - **Cannot** see the Home dashboard, profit, shop totals, other staff's bills/expenses, Purchases, Suppliers, or Books.

### What Passed Automatic Testing
- **Behind-the-scenes server checks:** **all passed** (code checks, 6 quick tests, and 11 full database tests covering logins, privacy between shops, billing, stock, expenses, invoices, accounting, ratios, role locks, returns/credit notes, day-end cash close, and shop/UPI settings).
- **Screen/website checks:** **all passed** (code checks, 32 screen tests, and final build).

### What Is Still Pending
- **Try it yourself in the browser** as Owner, Manager, and Staff (including printing a receipt and trying a barcode scanner).
- **Purchase bill returns/cancellations** and **batch-by-batch expiry tracking** (planned for later).
- **Real email sending** for password-reset links (needed before going live online).
- **Old unused sample dashboard files** are still sitting safely in the project folder until you say whether to remove them.

---

## Timeline of What We Built

### 15 December 2026 — First Screen Layout
- Set up the project folder and built the first clickable dashboard screen using sample numbers so we could review the look and feel.

### 16–18 December 2026 — Server, Database & Logins
- Built the behind-the-scenes server and database so every shop's data stays private and separate from every other shop.
- Added safe sign-up, login, logout, password recovery, shop invitations, and activity history.

### 19 December 2026 — Username Login & Team Accounts
- Added simple username + password login for staff who don't have an email address.
- Owners can add Managers and Staff; Managers can add Staff only.
- Turning off a staff account or resetting their password signs them out right away.

### 19 December 2026 — Inventory & Stock Entry
- Built a two-layer item list: a shared starter catalog of Indian grocery items plus each shop's own stock.
- Added a starter catalog of **93 products** (77 packaged items with 226 pack sizes + 16 loose items like rice, dal, and sugar) with test barcodes ready for scanning.
- Supports packaged items, loose weight items (like 25.5 kg), and shop-only items, plus live GST price previews (both tax-included MRP and tax-extra pricing).

### 19 December 2026 — Billing, Split Payments & Receipts
- Built the counter billing screen with live cart quantities and barcode search.
- Supports **5 payment methods**: Cash, UPI, Debit Card, Credit Card, and Udhaar (customer credit) — including splitting one bill across multiple methods.
- Automatically lowers stock, prevents selling more than what's on the shelf, handles cash change, stops accidental double-bills, and prints neat thermal-style receipts.

### 19 December 2026 — Customers (Udhaar) & Daily Expenses
- Tracks who owes the shop money, lets staff collect payments, shows full payment history, and offers a one-tap WhatsApp reminder link for valid 10-digit Indian mobile numbers.
- Stops deleting/hiding a customer while they still owe money.
- Tracks daily expenses with cash vs. digital totals and safe "void with reason" cancellation (never silently deletes records).

### 19 December 2026 — Invoices List & Download
- Tracks every bill as **Paid**, **Partial**, or **Due**.
- When a customer pays later, the money automatically clears their oldest unpaid bills first (or a specific bill you choose).
- Owners and Managers can view totals **By Staff** and **By Time** (day, week, month, or time of day) and download a spreadsheet (CSV).

### 19 December 2026 — Suppliers, Purchases & Accounting ("Books")
- Added Supplier profiles and wholesale purchase bills with GST, delivery/freight sharing, and split or credit payments.
- **Smart bookkeeping rule:** buying stock adds to **Inventory** (things the shop owns), not **Expenses**. Item cost only moves to **Profit & Loss** when items are actually sold.
- Automatically keeps the **Balance Sheet** balanced behind the scenes across purchases, sales, expenses, staff advances, stock damage, customer payments, and supplier payments.

### 19 December 2026 — Simple Live Home Dashboard & Final Role Menus
- Replaced all sample dashboard charts with live shop numbers.
- Removed the confusing line chart and replaced it with a simple **Where Sales Went** donut chart (plus an **Expense Split** view).
- Handled loss periods clearly (shows a clear red **Loss** badge instead of confusing negative slices).
- Removed the separate **Expenses** menu item and placed quick expense boxes right where each person needs them.
- Moved all **16 Store Ratios** into **Books** so the Home screen stays calm and easy to read.
- Locked down **Staff** so they only see **Billing**, **My Bills Today**, and read-only **Stock Check**.

### 19 December 2026 — Sprint 1: Void Bills, Returns, Credit Notes & Day-End Cash Close (*Galla* Check)
- **Void Bills & Sales Returns (Credit Notes):** Owners and Managers can now void full bills or return specific items with sequential financial-year Credit Notes (`CN-2627-0001`), printable receipts, and exact GST reversals.
- **Good vs. Damaged Returns:** Returning an item in good condition adds it back to sellable stock; marking it **Damaged** keeps shelf stock untouched and records it as stock loss automatically.
- **Smart Udhaar & Store Credit Exchanges:** Returns automatically reduce unpaid **Udhaar** on that bill first before refunding cash/UPI/card/store credit. **Return & Exchange** issues Store Credit and opens **Billing** ready to apply on the new bill.
- **Staff Request Flow:** Staff cannot void or refund directly — they can tap **Ask to cancel** on their own bills from today, which shows up in **Needs Attention** for Owner/Manager.
- **Day-End Cash Close (*Galla* Check):** Added `/cash-close` (via **Close Day** on Home/Operations) with automatic expected drawer math, note-counting helper (`₹500`, `₹200`, ...), **Matched / Short / Extra** status, automatic cash adjustment, date lock (`409`) preventing backdated edits to closed days, and **Owner-only Reopen Day**.

### 19 December 2026 — Sprint 2: Counter Speed & Customer Finish
- **Hold / Park Bill:** Staff and Owners can pause a bill with an optional note (**Hold** / `F4`), see a soft-amber **Held (N)** pill, and safely resume later (up to 10 drafts per shop & user). Holding does not lock stock; resuming checks live price, stock, and availability and warns before overwriting a non-empty cart.
- **Shop & Receipt Settings + Dynamic UPI QR:** Added an **Owner-only** **Settings** page (gear icon in the top header) for shop address, phone, GSTIN, UPI ID, payee name, footer note, and default print size (`58mm` / `80mm` / `A4`) with a live `₹1.00` test QR preview. Managers and Staff can read public settings for billing/receipts but get blocked (`403`) from editing them. Inside **Billing → Payment**, selecting **UPI** renders a local offline QR code that updates live to match the exact **UPI split amount**.
- **Thermal (`58mm` / `80mm`) & `A4` Print Layouts:** Bills, Invoices, **My Bills Today**, and Credit Notes share one printable view with a paper-size switcher remembered on the device, proper `@page` rules, GST slab breakdown, and amount in words + signature line on **A4** (never prints purchase cost or profit).
- **One-Tap WhatsApp Share & Copy Text:** Post-checkout receipts, invoice details, Credit Notes, and **My Bills Today** offer **WhatsApp** share (with optional phone prompt when missing) and **Copy Text**; long bills cap at 18 items, and Udhaar + UPI ID appear only when money is still due.
- **Counter Keyboard Shortcuts:** Added quiet desktop hints for `F2` / `/` (focus item search/barcode), `F4` (hold bill), `F8` (open Payment), and `Esc` (close topmost dialog/drawer).

## Phase 8 — free pilot release candidate
Based on GitHub main daea004, including both newer counter sprints. Kept the local development checkout separate. Added single-origin web serving, Render Free blueprint, Docker build, Prisma 7.10.1 PostgreSQL adapter, scoped Effect override, verified-access logout fallback and pending invitation invalidation. No production seed. Node 26 tests use jsdom storage via Vitest worker options.
Frontend lint, types, 32 tests and build passed. Backend lint, types, 7 tests and build passed. All 11 integration tests passed on disposable PostgreSQL with 11 migrations. The frontend emitted a large chunk warning and integration runs emitted pg query deprecation warnings. Docker is unavailable here. No public endpoint, hosted database, external mail delivery, demo login or participant feedback verified yet. Use docs/DEPLOYMENT.md before launch.

### Hosted pilot status
Neon Free provisioned in Singapore. A read-only query confirmed PostgreSQL 17.12 and zero public tables. Render returned HTTP 402 for the free Docker service and the workspace still lists zero services. No payment method added. Resolve workspace verification before retrying. Keep automatic deploys off and use codex/free-pilot. Verify migration history, HTTPS readiness and demo workflows before collecting pilot feedback.

### Card-free hosting
Render dashboard also required card verification for the zero-dollar instance. No card submitted. Prepared railway.json for the existing Dockerfile with database readiness checks. Railway connection, free workspace eligibility, Neon access, public HTTPS checks, demo logins and pilot feedback remain pending.
