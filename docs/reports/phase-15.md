# Phase 15 — Advanced expense management

**Completed locally** · [Phase index](README.md) · [Progress](../PROGRESS.md) · Deployment paused

## Executive summary

The main local BizFlow checkout now supports employee requests, independent review, owner-only voids, direct expense entry, optional receipt images, reusable entries, recurring schedules, filtered reporting and CSV download. Pending requests do not reduce operating profit. Historical expense amounts were preserved. No public hosting, cloud database or external receipt service was used.

## Who can do what

| Action | Employee | Manager | Owner |
|---|---|---|---|
| Submit a request and view own entries | Yes | Personal API | Personal API |
| Record directly and view business expenses | No | Yes | Yes |
| Decide another member's pending request | No | Yes | Yes |
| Approve own request | No | No | No |
| Void a posted expense with reason | No | No | Yes |
| Confirm or stop recurring expenses | No | Yes | Yes |
| Export a filtered report | No | Yes | Yes |
| Open attached receipts | Own only | Business | Business |

Management sees the direct posting form. The personal request endpoint also enforces independent review if a management member submits a request. Employee access is limited to the current business and authenticated submitter.

## Walkthrough

1. Open Expenses and choose **+ Expense**. Enter a category, optional subcategory, amount, date, payment method and description. Attach a JPEG or PNG if needed. Use **Use as template** on a previous entry to prefill fields for today. It creates a fresh request ID and does not copy a receipt or schedule.
2. Employees choose **Submit for approval**. Owners and managers can open the oldest pending month from the pending count or filter history by status. Review the receipt, approve and post, or reject with a reason.
3. Management can choose **Record expense** directly. A weekly or monthly selection posts the first entry and schedules the next due date. Expand **Recurring expenses** to confirm a due occurrence or stop future repeats.
4. Filter by month, specific day, category, method, status or text. Text search matches descriptions, categories and subcategories. Daily and category totals expand beneath total, cash and digital figures. **Export filtered CSV** downloads the full selection up to 10,000 records, independent of the 25-row page.
5. To correct a posted entry, an owner opens **Void expense**, enters a reason and confirms. The record and receipt remain visible. The source schedule stops if the voided entry established one. Record any corrected amount separately.

## Financial rules and examples

- Each entry has a single method. Digital combines UPI, card and bank. Monetary input is positive INR to two decimal places. The server uses decimal arithmetic.
- The report count includes matching history in all selected states. The monetary totals include only POSTED entries. A pending-only filter therefore shows zero posted spending. The CSV separates original amount and posted amount.
- Operating profit uses the expense date. Approval and voiding can change earlier periods. These actions record business events and do not transfer funds or reimburse staff.
- The database test submitted ₹90.99 via UPI. Pending spending was ₹0.00. Two simultaneous approvals produced one posting. With no revenue, operating profit became −₹90.99. Adding ₹0.01 cash produced ₹91.00 total. The owner voided the UPI expense and ₹0.01 remained. The request, approval and void generated three audit events.
- Monthly dates retain their original day where possible. A January 31, 2024 entry produced February 29, then March 31. Concurrent confirmation posted only one February entry. Weekly scheduling advances seven days. The API checks the current India calendar date before posting. No unattended posting job runs.

## Implementation

- **Frontend** — Operations.tsx selects the management or personal view. ExpenseActions.tsx handles receipt viewing, decision controls, recurring confirmation and spreadsheet-safe CSV export. The forms reuse the existing INR and responsive layout patterns.
- **Backend** — expenses.ts validates scoped input, handles atomic decisions, writes audit records and calculates filtered totals across pages. operations.ts keeps the personal route separate from management access. analytics.ts includes only posted expenses. app.ts restricts the larger request body limit to expense creation routes.
- **Receipt storage** — Sharp decodes JPEG and PNG files up to 1 MiB and 16 million pixels. The server removes metadata and stores a resized JPEG up to 1600 × 1600 in PostgreSQL. Images are fetched separately through authorized routes. Reports and exports do not include the bytes. The database keeps the processed copy only.
- **Database** — Migration 202612230002_expenses adds expense status, submitter and review history, void history, receipt fields, subcategory, cadence, next due date and scoped occurrence references. Existing rows default to POSTED. Historical submitter fields can be empty. A unique template and date constraint prevents duplicate occurrences.

See [API documentation](../API_DOCUMENTATION.md), [database schema](../DATABASE_SCHEMA.md), [security](../SECURITY.md) and [financial decisions](../DECISIONS.md).

## Verification

| Check | Result |
|---|---|
| Frontend lint, TypeScript and production build | Passed |
| Frontend tests | 47 passed across 12 files |
| Backend lint, TypeScript and build | Passed |
| Backend unit tests | 16 passed across 4 files |
| Isolated PostgreSQL integration tests | 10 passed across 10 files |
| Total automated tests | 73 passed |
| Chrome and Edge | Both passed the local browser suite |
| Responsive widths | 375, 768 and 1440 CSS pixels, no document overflow detected |
| Disposable database restore | All 25 tables and constraint checks matched |
| Local migration status | 16 migrations applied, schema current |
| Backend npm production audit | Two high-severity findings remain |

Database coverage includes malformed images, cross-business receipt denial, other submitter denial, employee restrictions, self-review prevention, concurrent approval and confirmation, literal search, daily cash and digital totals, rejection, void reasons, profit, audit history, future confirmation refusal and a 26-row export from page two. The browser checks created an expense, uploaded and decoded a receipt, reused an entry, triggered a CSV download and voided the expense in a disposable shop.

The first restore comparison identified parentheses that PostgreSQL regrouped in the earlier SaleItem returned-quantity constraint. The verifier now accepts only the two observed equivalent forms of that exact expression. It retains the four predicates, constraint name and validation flag. The complete browser and restore suite passed on rerun.

## Local data safeguards

Before migration, pg_dump created before-phase15-1798043651150.dump under the local BizFlow Backups directory. Its archive catalog was readable. Counts and aggregate values for expenses, sales, sale items, payments, stock, purchases, customer credit and credit notes matched after migration. All existing expenses were posted without new receipts or schedules. The restore exercise used disposable fixture data. The real local backup was not restored in this run.

## Unresolved risks and limits

- npm audit --omit=dev reported two high-severity findings along the Prisma 7.10.1 → mysql2 3.24.4 dependency path. npm proposed a breaking upgrade to Prisma 8.0.1. BizFlow uses PostgreSQL. No MySQL execution path was established by these tests. No forced upgrade was applied. Review the dependency separately before release.
- The PostgreSQL driver emitted a warning about overlapping queries on a client. Review before pg 9.
- Browser evidence covers headless Chrome and Edge, both Chromium-based. No physical devices, Firefox or WebKit checks for this phase. No sustained receipt-upload load test.
- Receipts are processed images, one per new expense. Keep originals separately if needed. Backup growth, retention and access controls require operational review. No PDF attachment, automatic payment, scheduled bank debit or reimbursement service is included.
- Deployment stays paused. Local verification does not establish production readiness.
