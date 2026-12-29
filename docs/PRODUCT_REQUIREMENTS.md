# MVP
Help a shopkeeper review sales, margin, customer dues and stock before opening the shop. Phase 1 must allow finding an invoice by product or ID, filtering payment status and comparing sales and gross profit across three periods on phone and desktop.
Later deliver business-scoped inventory, billing, credit, purchases, expenses and actionable insights. Offline synchronization is deferred.

## Live dashboard and account management
The reference file is references/dashboard-reference.webp.png. The dashboard uses the authenticated profile, business selector, category revenue, stock counts and live invoices. Owners and managers see financial summaries. Employees retain operational counts, search and invoice history. The default period is the current IST calendar week to date. The period selector updates sales, gross profit, category ranking and the profitability component of health. Pending credit and stock are current. Transaction search and payment status filters use all invoice dates. No historical comparison is synthesized. The health gauge uses the formula in DECISIONS.md.

Settings supports business name and address updates for owners, owner invitations, role changes and member removal. Managers can read the roster. Employees see a read-only profile. Password recovery and invitations require SMTP. The in-memory test delivery mechanism does not send external messages.
