# Decisions
Use the supplied PNG reference, local Manrope font and a single sample business. Search scopes to recent transactions. Period controls affect only the sales report. Summary cards show the sample week. No persistence or inferred health formula.
18 December 2026. User approved bcrypt, JWTs, rotating cookies, origin checks, owner-only membership changes, SMTP links and isolated PostgreSQL tests. No Phase 3 work.
Phase 3 approved two-decimal INR and three-decimal quantities. Excess precision is rejected. Keep units fixed and require zero balance for archiving to preserve historical interpretation. Backend Vite uses Rollup WebAssembly 4.71.0 due to Windows blocking the native library.
Phase 4 approved half-up rounding to paise on quantity times catalog price, followed by a fixed line discount and separately rounded percentage tax. Rates range from 0 to 100 with two decimals. Invoice numbers start at BF-000001 per business. Credit is the outstanding amount on an invoice. A cancellation reactivates archived stock and does not move money.
19 December 2026. Approved ID-based customer linking without automatic historical matching. An unpaid balance becomes overdue the day after its explicit due date in Asia/Kolkata. Orders are received in full once. Use exact decimal quantities and round each line half-up to paise. Receipt replaces the unit purchase cost for future sales. Existing sale snapshots remain unchanged. Operating expenses exclude purchases.

## Phase 6 reporting rules
Use IST, Monday weeks and calendar years through today. Exclude cancelled invoices. Net sales exclude tax and include discounts. Round captured cost times quantity half up to paise per line. Estimated operating profit subtracts recorded expenses from gross profit. Negative line losses already affect gross profit. Group products by current category. Value active inventory at current purchase cost. Credit and stock are current snapshots.

Alert defaults are 15% gross margin, 20% aggregate product discount against pre-discount sales and reductions of at least 25% of prior stock. Damage and expiry estimates depend on adjustment wording. Slow and inactive stock tie up capital. Overdue credit represents collection risk.

Use trailing 30-day units divided by elapsed product history capped at 30 days. Require seven days of history. Positive demand times lead days from the latest received supplier plus product minimum gives the reorder point. Show pending orders separately. No automatic orders. Flag days of supply at or above the selected window or stocked products with a full window of inactivity.

Health averages operating margin clipped to 0–100%, active products above minimum and outstanding credit share within terms (100% without balances). Hide the score without positive net sales or active products. This heuristic combines period profitability and live operational measures.


## Phase 13 — Customer credit and supplier accounts

Approved owner and manager postings. Allocate by invoice creation time then ID, preserve explicit overdue dates and show advances separately. Restore applied credit on cancellation. Supplier liability starts on receipt. Use largest remainders by merchandise value with product ID ties for freight. Record the exact invoice total separately from rounded unit cost. See [report](reports/phase-13.md).


## Phase 14 — Returns and exchanges

Approved cumulative paise rounding, dues first, restoration of used store credit, exchange offset and manual settlement. The credited amount is the difference between rounded cumulative gross values. Tax is apportioned to cumulative gross credit, discount to cumulative quantity. Full returns reconcile to original totals. Store credit restored on the original invoice stays available on the customer account. Replacement discounts and tax start at zero and can be entered before preview.

Analytics restate the original sale period. Returned quantities reduce demand. Damaged units remain a cost and never increase saleable stock. A replacement is a sale on its own issue date. Cancellations cannot bypass a pending decision or unwind an invoice with a credit note or a linked replacement.


## Phase 15 — Advanced expense management

Staff requests require an independent decision. Management may post directly. Only an owner can void a posted expense. No deletion or automatic cash movement. Only POSTED rows affect the expense date's operating profit. Digital combines bank, card and UPI. Weekly schedules advance seven days. Monthly schedules clamp to the target month and return to the original anchor when possible. The first entry posts immediately. Every later occurrence requires confirmation on or after its due date in India. Stopping a schedule preserves history. Voiding its source stops future repeats.


## Phase 16 — Advanced accounting

The accounting screen uses monthly INR accrual reports with IST event dates. The existing Analytics screen keeps its earlier sale-period restatement policy. Profit and loss covers the selected month. Balance sheet and trial balance include prior periods. Historical nominal account balances remain in the cumulative trial balance. There is no year-end closing transfer. Receipts increase inventory at verified payable total including freight. Sale-time unit costs release inventory. Returned good units restore inventory and damaged units retain cost. No cost is invented for unverified purchases, opening stock or manual adjustments. Owners can record documented differences with balanced journals.

Cash and bank include recorded manual settlement and digital tenders. Customer advances use only excess amounts from collections. Credit use, credit restoration and exchange offsets are noncash. Expense recognition follows the expense date. Voids reverse on the later of expense date and void date. Manual opening and adjustment journals do not alter invoice, item or supplier records. See the [Phase 16 report](reports/phase-16.md) for ratios, cash-flow classification and limitations.

## Phase 17 - Daily cash closing

Use one shared drawer per business and IST date. Opening float is confirmed manually, with explained corrections. Exclude accounting OPENING entries and their reversals to prevent duplication. Add signed cash ledger movements to the float. Reconcile signed UPI and card movements separately using original methods and supplier split amounts. Keep unclassified bank entries separate. Manual counts never create journal entries. Differences are actual minus expected. Preserve snapshots on reopening and flag changes on refresh.


## Phase 19 - Fractional return costs

Use the invoice line unit cost and round half up to paise separately for the original quantity and cumulative good quantity returned. Subtract the latter from the former in Analytics. This matches ledger cost of goods sold plus damaged goods expense over the same transactions. Preserve the existing credit, tax and unit calculations. No backfill.
