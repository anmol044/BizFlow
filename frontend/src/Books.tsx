import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import {
  errorMessage,
  getAccountingSettings,
  getBalanceSheet,
  getJournal,
  getProfitAndLoss,
  getTrialBalance,
  postManualEntry,
  updateAccountingSettings,
  type JournalSourceType,
  type ManualEntryInput,
} from "./api";
import { formatInrString } from "./gst";

type BooksTab = "BALANCE_SHEET" | "PNL" | "TRIAL" | "JOURNAL";
type RangePreset = "TODAY" | "WEEK" | "MONTH" | "CUSTOM";

const PLAIN_ACCOUNT_NAMES: Record<string, string> = {
  "1010": "Cash in Hand",
  "1020": "UPI & Bank",
  "1100": "Customer Udhaar",
  "1200": "Inventory Stock",
  "1300": "Input GST Credit",
  "1400": "Staff Advances",
  "2010": "Supplier Payables",
  "2100": "Output GST Payable",
  "3010": "Owner's Capital",
  "3020": "Owner's Drawings",
  "3900": "Profit Earned",
};

const SOURCE_LABELS: Record<JournalSourceType, string> = {
  OPENING_BALANCE: "Opening",
  PURCHASE: "Purchase",
  SUPPLIER_PAYMENT: "Supplier Payment",
  SALE: "Sale",
  COGS: "COGS",
  CUSTOMER_PAYMENT: "Udhaar Payment",
  EXPENSE: "Expense",
  EXPENSE_VOID: "Expense Void",
  STOCK_ADJUSTMENT: "Stock Adjust",
  OWNER_CAPITAL: "Capital",
  OWNER_DRAWING: "Drawing",
  TRANSFER: "Transfer",
  TAX_PAYMENT: "GST Payment",
  REVERSAL: "Reversal",
};

function istDate(offsetDays = 0) {
  return new Date(Date.now() + 5.5 * 3600000 + offsetDays * 86400000)
    .toISOString()
    .slice(0, 10);
}

function istMonthStart() {
  const d = new Date(Date.now() + 5.5 * 3600000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

function formatIstDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function RecordEntryDrawer({
  businessId,
  onClose,
  onPosted,
}: {
  businessId: string;
  onClose: () => void;
  onPosted: (msg: string) => Promise<void>;
}) {
  const [entryType, setEntryType] = useState<ManualEntryInput["type"]>("OWNER_CAPITAL");
  const [account, setAccount] = useState<"CASH" | "BANK">("CASH");
  const [fromAccount, setFromAccount] = useState<"CASH" | "BANK">("CASH");
  const [toAccount, setToAccount] = useState<"CASH" | "BANK">("BANK");
  const [amount, setAmount] = useState("");
  const [cashPaid, setCashPaid] = useState("0");
  const [inputGstOffset, setInputGstOffset] = useState("0");
  const [obCash, setObCash] = useState("0");
  const [obBank, setObBank] = useState("0");
  const [obAr, setObAr] = useState("0");
  const [obStock, setObStock] = useState("0");
  const [obAp, setObAp] = useState("0");
  const [entryDate, setEntryDate] = useState(() => istDate(0));
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");

  const mutation = useMutation({
    mutationFn: () => {
      const base = {
        entryDate,
        description: description.trim() || undefined,
      };
      let payload: ManualEntryInput;
      if (entryType === "OWNER_CAPITAL") {
        payload = { type: "OWNER_CAPITAL", account, amount: amount.trim(), ...base };
      } else if (entryType === "OWNER_DRAWING") {
        payload = { type: "OWNER_DRAWING", account, amount: amount.trim(), ...base };
      } else if (entryType === "TRANSFER") {
        payload = {
          type: "TRANSFER",
          fromAccount,
          toAccount,
          amount: amount.trim(),
          ...base,
        };
      } else if (entryType === "TAX_PAYMENT") {
        payload = {
          type: "TAX_PAYMENT",
          account,
          cashPaid: cashPaid.trim() || "0",
          inputGstOffset: inputGstOffset.trim() || "0",
          ...base,
        };
      } else {
        payload = {
          type: "OPENING_BALANCE",
          cash: obCash.trim() || "0",
          bank: obBank.trim() || "0",
          ar: obAr.trim() || "0",
          stock: obStock.trim() || "0",
          ap: obAp.trim() || "0",
          ...base,
        };
      }
      return postManualEntry(businessId, payload);
    },
    onSuccess: async (entry) => {
      await onPosted(`Posted ${SOURCE_LABELS[entry.sourceType]} entry.`);
      onClose();
    },
    onError: (err) => setError(errorMessage(err)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError("");
    mutation.mutate();
  };

  return (
    <div className="drawer-backdrop" role="presentation" onClick={onClose}>
      <aside
        className="side-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="record-entry-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row mb-3">
          <h2 id="record-entry-title">Record Entry</h2>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            aria-label="Close drawer"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <form className="auth-form" onSubmit={submit}>
          <label className="field">
            <span>Entry Type</span>
            <select
              value={entryType}
              onChange={(e) =>
                setEntryType(e.target.value as ManualEntryInput["type"])
              }
            >
              <option value="OWNER_CAPITAL">Add Capital</option>
              <option value="OWNER_DRAWING">Owner Drawing</option>
              <option value="TRANSFER">Cash ↔ Bank Transfer</option>
              <option value="TAX_PAYMENT">Pay GST</option>
              <option value="OPENING_BALANCE">Opening Balance</option>
            </select>
          </label>

          {(entryType === "OWNER_CAPITAL" || entryType === "OWNER_DRAWING") && (
            <>
              <label className="field">
                <span>Account</span>
                <select
                  value={account}
                  onChange={(e) => setAccount(e.target.value as "CASH" | "BANK")}
                >
                  <option value="CASH">Cash in Hand</option>
                  <option value="BANK">UPI &amp; Bank</option>
                </select>
              </label>
              <label className="field">
                <span>Amount (₹)</span>
                <input
                  required
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
            </>
          )}

          {entryType === "TRANSFER" && (
            <>
              <div className="inv-form">
                <label className="field">
                  <span>From</span>
                  <select
                    value={fromAccount}
                    onChange={(e) => setFromAccount(e.target.value as "CASH" | "BANK")}
                  >
                    <option value="CASH">Cash in Hand</option>
                    <option value="BANK">UPI &amp; Bank</option>
                  </select>
                </label>
                <label className="field">
                  <span>To</span>
                  <select
                    value={toAccount}
                    onChange={(e) => setToAccount(e.target.value as "CASH" | "BANK")}
                  >
                    <option value="BANK">UPI &amp; Bank</option>
                    <option value="CASH">Cash in Hand</option>
                  </select>
                </label>
              </div>
              <label className="field">
                <span>Amount (₹)</span>
                <input
                  required
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
            </>
          )}

          {entryType === "TAX_PAYMENT" && (
            <>
              <label className="field">
                <span>Paid From</span>
                <select
                  value={account}
                  onChange={(e) => setAccount(e.target.value as "CASH" | "BANK")}
                >
                  <option value="BANK">UPI &amp; Bank</option>
                  <option value="CASH">Cash in Hand</option>
                </select>
              </label>
              <label className="field">
                <span>Cash Paid (₹)</span>
                <input
                  inputMode="decimal"
                  value={cashPaid}
                  onChange={(e) => setCashPaid(e.target.value)}
                />
              </label>
              <label className="field">
                <span>Input GST Credit Used (₹)</span>
                <input
                  inputMode="decimal"
                  value={inputGstOffset}
                  onChange={(e) => setInputGstOffset(e.target.value)}
                />
              </label>
            </>
          )}

          {entryType === "OPENING_BALANCE" && (
            <div className="inv-form">
              <label className="field">
                <span>Cash (₹)</span>
                <input inputMode="decimal" value={obCash} onChange={(e) => setObCash(e.target.value)} />
              </label>
              <label className="field">
                <span>UPI &amp; Bank (₹)</span>
                <input inputMode="decimal" value={obBank} onChange={(e) => setObBank(e.target.value)} />
              </label>
              <label className="field">
                <span>Customer Udhaar (₹)</span>
                <input inputMode="decimal" value={obAr} onChange={(e) => setObAr(e.target.value)} />
              </label>
              <label className="field">
                <span>Stock Value (₹)</span>
                <input inputMode="decimal" value={obStock} onChange={(e) => setObStock(e.target.value)} />
              </label>
              <label className="field field-full">
                <span>Supplier Payables (₹)</span>
                <input inputMode="decimal" value={obAp} onChange={(e) => setObAp(e.target.value)} />
              </label>
            </div>
          )}

          <label className="field">
            <span>Date</span>
            <input
              type="date"
              value={entryDate}
              onChange={(e) => setEntryDate(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Note (optional)</span>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>

          {error && (
            <p className="alert alert-error" role="alert">
              {error}
            </p>
          )}
          <button
            type="submit"
            className="btn btn-primary"
            disabled={mutation.isPending}
          >
            {mutation.isPending ? "Posting…" : "Post Entry"}
          </button>
        </form>
      </aside>
    </div>
  );
}

export default function Books({
  businessId,
  businessName,
}: {
  businessId: string;
  businessName: string;
}) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<BooksTab>("BALANCE_SHEET");
  const [asOf, setAsOf] = useState(() => istDate(0));
  const [preset, setPreset] = useState<RangePreset>("MONTH");
  const [customFrom, setCustomFrom] = useState(() => istMonthStart());
  const [customTo, setCustomTo] = useState(() => istDate(0));
  const [sourceFilter, setSourceFilter] = useState<"" | JournalSourceType>("");
  const [entryOpen, setEntryOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [gstError, setGstError] = useState("");

  const { from, to } = useMemo(() => {
    if (preset === "TODAY") return { from: istDate(0), to: istDate(0) };
    if (preset === "WEEK") return { from: istDate(-6), to: istDate(0) };
    if (preset === "MONTH") return { from: istMonthStart(), to: istDate(0) };
    return { from: customFrom, to: customTo };
  }, [customFrom, customTo, preset]);

  const settingsQuery = useQuery({
    queryKey: ["books", businessId, "settings"],
    queryFn: () => getAccountingSettings(businessId),
  });

  const bsQuery = useQuery({
    queryKey: ["books", businessId, "bs", asOf],
    queryFn: () => getBalanceSheet(businessId, asOf),
    enabled: tab === "BALANCE_SHEET",
  });

  const pnlQuery = useQuery({
    queryKey: ["books", businessId, "pnl", from, to],
    queryFn: () => getProfitAndLoss(businessId, { from, to }),
    enabled: tab === "PNL",
  });

  const tbQuery = useQuery({
    queryKey: ["books", businessId, "tb", asOf],
    queryFn: () => getTrialBalance(businessId, asOf),
    enabled: tab === "TRIAL",
  });

  const journalQuery = useQuery({
    queryKey: ["books", businessId, "journal", from, to, sourceFilter],
    queryFn: () =>
      getJournal(businessId, {
        from,
        to,
        sourceType: sourceFilter || undefined,
      }),
    enabled: tab === "JOURNAL",
  });

  const gstMutation = useMutation({
    mutationFn: (vars: { isGstRegistered: boolean; confirmOverride?: boolean }) =>
      updateAccountingSettings(businessId, vars),
    onSuccess: async (res) => {
      setGstError("");
      setNotice(
        res.isGstRegistered
          ? "GST-registered accounting enabled."
          : "Non-GST accounting enabled.",
      );
      await queryClient.invalidateQueries({ queryKey: ["books", businessId] });
    },
    onError: (err) => setGstError(errorMessage(err)),
  });

  const refreshAll = async (msg: string) => {
    setNotice(msg);
    await queryClient.invalidateQueries({ queryKey: ["books", businessId] });
  };

  const bs = bsQuery.data;
  const pnl = pnlQuery.data;
  const tb = tbQuery.data;

  return (
    <div className="stack">
      <div className="row flex-wrap">
        <div>
          <h2>Books</h2>
          <small>{businessName} · Balance Sheet &amp; Profit</small>
        </div>
        <div className="row gap-2">
          {bs && tab === "BALANCE_SHEET" && (
            <span className={bs.isBalanced ? "pill-balanced" : "pill-warn"}>
              {bs.isBalanced
                ? "Balanced · ₹0.00 diff"
                : `Diff · ${formatInrString(bs.balanceDiff)}`}
            </span>
          )}
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setEntryOpen(true)}
          >
            <Plus size={14} aria-hidden /> Record Entry
          </button>
        </div>
      </div>

      <div className="chip-group" role="tablist" aria-label="Accounting views">
        {(
          [
            ["BALANCE_SHEET", "Balance Sheet"],
            ["PNL", "Profit & Loss"],
            ["TRIAL", "Trial Balance"],
            ["JOURNAL", "Journal"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            className={`chip ${tab === k ? "chip-active" : ""}`}
            onClick={() => setTab(k)}
          >
            {label}
          </button>
        ))}
      </div>

      {notice && (
        <p className="alert alert-ok" role="status">
          {notice}
        </p>
      )}
      {gstError && (
        <p className="alert alert-error" role="alert">
          {gstError}
        </p>
      )}

      {(tab === "BALANCE_SHEET" || tab === "TRIAL") && (
        <div className="row flex-wrap gap-2">
          <label className="row gap-2" style={{ fontSize: 13 }}>
            <span>As of</span>
            <input
              type="date"
              className="date-input"
              value={asOf}
              onChange={(e) => setAsOf(e.target.value)}
            />
          </label>
          {settingsQuery.data && tab === "BALANCE_SHEET" && (
            <label className="toggle-row">
              <input
                type="checkbox"
                checked={settingsQuery.data.isGstRegistered}
                onChange={(e) => {
                  const next = e.target.checked;
                  if (settingsQuery.data!.hasPostedGstEntries) {
                    if (
                      !window.confirm(
                        "GST entries already exist. Change GST registration mode anyway?",
                      )
                    ) {
                      return;
                    }
                    gstMutation.mutate({ isGstRegistered: next, confirmOverride: true });
                  } else {
                    gstMutation.mutate({ isGstRegistered: next });
                  }
                }}
              />
              GST-registered shop
            </label>
          )}
        </div>
      )}

      {(tab === "PNL" || tab === "JOURNAL") && (
        <div className="row flex-wrap gap-2">
          <div className="chip-group" role="group" aria-label="Date range">
            {(
              [
                ["TODAY", "Today"],
                ["WEEK", "7 Days"],
                ["MONTH", "This Month"],
                ["CUSTOM", "Custom"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={`chip ${preset === k ? "chip-active" : ""}`}
                onClick={() => setPreset(k)}
              >
                {label}
              </button>
            ))}
          </div>
          {preset === "CUSTOM" && (
            <div className="row gap-2">
              <input
                type="date"
                aria-label="From date"
                className="date-input"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
              />
              <input
                type="date"
                aria-label="To date"
                className="date-input"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
              />
            </div>
          )}
        </div>
      )}

      {tab === "BALANCE_SHEET" && (
        <>
          {bsQuery.isLoading ? (
            <section>Loading balance sheet…</section>
          ) : !bs ? (
            <section className="alert alert-error">Could not load balance sheet.</section>
          ) : (
            <>
              {bs.warnings.length > 0 && (
                <div className="helper-note">
                  {bs.warnings.map((w) => (
                    <div key={w}>• {w}</div>
                  ))}
                </div>
              )}

              <div className="bs-grid">
                <section aria-labelledby="assets-heading">
                  <h3 id="assets-heading" className="pos-title mb-2">
                    Assets
                  </h3>
                  {bs.assets.map((a) => (
                    <div className="bs-row" key={a.code}>
                      <span>{PLAIN_ACCOUNT_NAMES[a.code] ?? a.name}</span>
                      <strong className="num-col">{formatInrString(a.amount)}</strong>
                    </div>
                  ))}
                  <div className="bs-total">
                    <span>Total Assets</span>
                    <span className="num-col">{formatInrString(bs.totalAssets)}</span>
                  </div>
                </section>

                <section aria-labelledby="liab-eq-heading">
                  <h3 id="liab-eq-heading" className="pos-title mb-2">
                    Liabilities &amp; Equity
                  </h3>
                  <div className="bs-subhead">Liabilities</div>
                  {bs.liabilities.map((l) => (
                    <div className="bs-row" key={l.code}>
                      <span>{PLAIN_ACCOUNT_NAMES[l.code] ?? l.name}</span>
                      <strong className="num-col">{formatInrString(l.amount)}</strong>
                    </div>
                  ))}
                  <div className="bs-subhead">Equity</div>
                  {bs.equity.map((e) => (
                    <div className="bs-row" key={e.code}>
                      <span>{PLAIN_ACCOUNT_NAMES[e.code] ?? e.name}</span>
                      <strong className="num-col">{formatInrString(e.amount)}</strong>
                    </div>
                  ))}
                  <div className="bs-total">
                    <span>Total Liabilities &amp; Equity</span>
                    <span className="num-col">
                      {formatInrString(bs.totalLiabilitiesAndEquity)}
                    </span>
                  </div>
                </section>
              </div>

              <section>
                <details>
                  <summary style={{ cursor: "pointer", fontWeight: 700, fontSize: 13 }}>
                    Reconciliation Checks (Book vs Sub-ledger)
                  </summary>
                  <div className="overflow-auto mt-3">
                    <table>
                      <thead>
                        <tr>
                          <th>Check</th>
                          <th className="num-col">Book (GL)</th>
                          <th className="num-col">Sub-ledger</th>
                          <th className="num-col">Variance</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[
                          ["Inventory Stock", bs.reconciliation.stockValuationCheck],
                          ["Customer Udhaar", bs.reconciliation.arCheck],
                          ["Supplier Payables", bs.reconciliation.apCheck],
                        ].map(([label, c]) => {
                          const check = c as {
                            bookBalance: string;
                            subledgerBalance: string;
                            variance: string;
                          };
                          return (
                            <tr key={label as string}>
                              <td>{label as string}</td>
                              <td className="num-col">
                                {formatInrString(check.bookBalance)}
                              </td>
                              <td className="num-col">
                                {formatInrString(check.subledgerBalance)}
                              </td>
                              <td
                                className={`num-col ${
                                  check.variance === "0.00" ? "text-ok" : "text-err"
                                }`}
                              >
                                {formatInrString(check.variance)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </details>
              </section>
            </>
          )}
        </>
      )}

      {tab === "PNL" && (
        <section>
          {pnlQuery.isLoading ? (
            <p>Loading profit &amp; loss…</p>
          ) : !pnl ? (
            <p className="alert alert-error">Could not load Profit &amp; Loss.</p>
          ) : (
            <div className="stack" style={{ gap: 12 }}>
              {pnl.unpricedSaleItemsCount > 0 && (
                <p className="helper-note">
                  {pnl.unpricedSaleItemsCount} sold item(s) had no cost price
                  recorded yet, so COGS may be understated.
                </p>
              )}
              <div>
                <div className="bs-row">
                  <span>Sales Revenue</span>
                  <strong className="num-col">{formatInrString(pnl.revenue)}</strong>
                </div>
                <div className="bs-row">
                  <span>Less: Cost of Goods Sold (COGS)</span>
                  <strong className="num-col">-{formatInrString(pnl.cogs)}</strong>
                </div>
                <div className="bs-total">
                  <span>
                    Gross Profit ({pnl.grossMarginPct}%)
                  </span>
                  <span className="num-col">{formatInrString(pnl.grossProfit)}</span>
                </div>
              </div>

              <div>
                <div className="bs-subhead">Operating Expenses</div>
                {pnl.operatingExpenses.length === 0 ? (
                  <p className="meta-line">No expenses recorded in this period.</p>
                ) : (
                  pnl.operatingExpenses.map((e) => (
                    <div className="bs-row" key={e.code}>
                      <span>{e.name}</span>
                      <strong className="num-col">{formatInrString(e.amount)}</strong>
                    </div>
                  ))
                )}
                <div className="bs-row">
                  <span>Total Operating Expenses</span>
                  <strong className="num-col">
                    {formatInrString(pnl.totalOperatingExpenses)}
                  </strong>
                </div>
              </div>

              <div className="totals-box">
                <div className="row grand-row">
                  <span>Net Profit</span>
                  <span className="num-col">{formatInrString(pnl.netProfit)}</span>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {tab === "TRIAL" && (
        <section>
          {tbQuery.isLoading ? (
            <p>Loading trial balance…</p>
          ) : !tb ? (
            <p className="alert alert-error">Could not load trial balance.</p>
          ) : (
            <div className="overflow-auto">
              <div className="row mb-3">
                <h3 className="pos-title">Trial Balance</h3>
                <span className={tb.isBalanced ? "pill-balanced" : "pill-warn"}>
                  {tb.isBalanced ? "Balanced" : "Out of balance"}
                </span>
              </div>
              <table>
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Account</th>
                    <th className="num-col">Debit</th>
                    <th className="num-col">Credit</th>
                  </tr>
                </thead>
                <tbody>
                  {tb.rows
                    .filter((r) => r.debit !== "0.00" || r.credit !== "0.00")
                    .map((r) => (
                      <tr key={r.code}>
                        <td>{r.code}</td>
                        <td>{r.name}</td>
                        <td className="num-col">{formatInrString(r.debit)}</td>
                        <td className="num-col">{formatInrString(r.credit)}</td>
                      </tr>
                    ))}
                  <tr style={{ fontWeight: 800 }}>
                    <td colSpan={2}>Total</td>
                    <td className="num-col">{formatInrString(tb.totalDebits)}</td>
                    <td className="num-col">{formatInrString(tb.totalCredits)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === "JOURNAL" && (
        <section>
          <div className="inv-toolbar mb-3">
            <select
              aria-label="Journal source filter"
              value={sourceFilter}
              onChange={(e) =>
                setSourceFilter(e.target.value as "" | JournalSourceType)
              }
            >
              <option value="">All sources</option>
              {Object.entries(SOURCE_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          {journalQuery.isLoading ? (
            <p>Loading journal…</p>
          ) : !journalQuery.data?.entries.length ? (
            <p className="empty-box">No journal entries in this range.</p>
          ) : (
            <div className="timeline">
              {journalQuery.data.entries.map((entry) => (
                <div className="sub-card" key={entry.id}>
                  <div className="row mb-2">
                    <div>
                      <span className="source-badge">
                        {SOURCE_LABELS[entry.sourceType]}
                      </span>{" "}
                      <strong>{entry.description}</strong>
                    </div>
                    <small>{formatIstDateTime(entry.entryDate)}</small>
                  </div>
                  <table>
                    <thead>
                      <tr>
                        <th>Account</th>
                        <th className="num-col">Debit</th>
                        <th className="num-col">Credit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {entry.lines.map((l) => (
                        <tr key={l.id}>
                          <td>
                            {l.accountCode} · {l.accountName}
                          </td>
                          <td className="num-col">
                            {l.debit === "0.00" ? "—" : formatInrString(l.debit)}
                          </td>
                          <td className="num-col">
                            {l.credit === "0.00" ? "—" : formatInrString(l.credit)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {entryOpen && (
        <RecordEntryDrawer
          businessId={businessId}
          onClose={() => setEntryOpen(false)}
          onPosted={refreshAll}
        />
      )}
    </div>
  );
}
