# BizFlow
Open / for the public, multilingual sample shop. Use /dashboard for the business workspace or /dashboard?register=1 to open registration when signed out. The dashboard uses live business records. See [progress](docs/PROGRESS.md) and [roadmap](docs/ROADMAP.md).

With Node 26 and npm 11 in PowerShell run

    cd frontend
    npm.cmd ci
    npm.cmd run dev

Open the local URL printed by Vite. Run the API in a second terminal and sign in to your business.

## Backend
The Prisma CLI, client and PostgreSQL adapter are pinned to 7.10.1. The CLI reads prisma.config.ts. Regenerate the client after dependency changes. A scoped override keeps @prisma/config on Effect 3.22.6.
From the repository root with PostgreSQL 17 command-line tools on PATH, run the isolated verification without configuring credentials.

    cd backend
    npm.cmd ci
    npm.cmd run generate
    npm.cmd test
    npm.cmd run test:isolated

For persistent development use a dedicated empty local PostgreSQL database and a role that owns its schema. Copy backend/.env.example to backend/.env if absent. Set DATABASE_URL for that database, URL-encoding the password. Generate an independent JWT_SECRET locally with the following command and keep it private.

    node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"

POSTGRES_PASSWORD is only used by the optional Compose service. Avoid running Compose on an occupied port. Configure SMTP_URL and MAIL_FROM to deliver email. From backend run

    npm.cmd run migrate
    npm.cmd run dev

Use http://localhost:4000/api/v1/openapi.json and http://localhost:4000/api/v1/ready. Run the frontend on http://localhost:5173 in another terminal for emailed links. Use the same hostname for both. Set VITE_API_URL to override the API origin. The dashboard uses live tenant data.
## Phase 3 inventory
Run npm.cmd run dev in backend and frontend in separate terminals. Open http://localhost:5173/inventory and sign in. The dashboard uses saved invoices. Inventory uses PostgreSQL. For new installations run the backend migrations first.

Owners and managers can add or rename categories, create products and edit catalog details. Units are fixed after creation. Use Adjust for a signed change and enter a reason. Low stock is positive stock at or below the minimum. Out of stock means zero. Archive only when the balance reaches zero. Archived records retain history and reserve their codes.

Download the template and fill every column except optional barcode. Preserve codes as text. Use plain decimal values without currency symbols or grouping. Import creates 1–25 products per batch, up to 100 KB per file. Duplicate codes roll back the entire batch. Export includes all active products and purchase prices. Keep exported files private.

## Phase 4 sales and billing
Open /sales with both services running. Select the correct business, search for products, add up to 50 different items and set quantities. Discounts are fixed INR amounts per line. Tax is optional and applied after discount. Drafts only last on this page. Stock and prices are rechecked on checkout. Remove and re-add stale lines to load new prices.

For cash, UPI or card leave Received blank for full payment or enter a positive partial amount. Choose credit for no collection. Name the customer for outstanding balances. Issue invoice writes the sale, receipt and stock changes together. For an uncertain network result, check history before starting another draft.

Search invoice history by number, customer, product or SKU. Open an invoice for its PDF and later payments. Owners and managers may cancel with a reason. This restores inventory, including reactivating archived products, and records reversals. No funds are transferred. Process any refund separately. The PDF uses a Latin font and has not been reviewed for GST compliance.

## Phase 5 business operations
Start the frontend and backend as above. Sign in and choose the same business on each page.

- /customers supports profile lookup and creation. At checkout choose a profile to link a new invoice. To match a historical invoice, open All named invoices, view the invoice and confirm the correct profile. Only linked invoices appear in the profile ledger. Check contact details carefully as there is no reassignment action. Outstanding and Overdue include unmatched invoices as well.
- /suppliers stores contact details and expected delivery days. Filter purchase history by supplier to see product prices.
- /purchases accepts an order reference and 1–50 distinct active products. Review quantities and supplier prices before placing the order. Enter the supplier invoice number and date only once all items arrive. Confirming receipt adds stock and sets the unit cost for future sales. Partial receiving and purchase returns are unavailable.
- /expenses records positive operating expenses by date, category, description and payment method. Report month controls totals, category breakdowns and history. Inventory purchases are excluded.

Owners and managers have full operations access. Employees can look up and create customers, choose profiles and collect against invoices. They cannot edit profiles, match old invoices, read profile ledgers or manage suppliers, purchases and expenses.


## Phase 6 reporting and insights
Open / for live invoice activity and searchable history, /analytics for operational counts, and /insights for stock and collection recommendations. Select a 30, 60 or 90 day inactivity window. Products must have existed for the full window and still be in stock to qualify. The gauge shows the share of active products above their minimum. An empty catalog shows a dash.
Owners and managers can review financial trends, product and category rankings and business health. Open /insights for margin alerts, loss estimates, stock forecasts and suggested actions. Reports use India calendar dates. Current credit and stock values stay current when selecting older periods.
