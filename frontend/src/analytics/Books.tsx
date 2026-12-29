import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Workspace from "../inventory/Workspace";
import { api } from "../inventory/api";
import { AccountTable, inr, type Sheet } from "./AccountTable";
import { paise, decimal } from "../sales/draft";
type Account = {
  key: string;
  name: string;
  type: string;
  opening: string;
  closing: string;
};
type Manual = {
  id: string;
  date: string;
  memo: string;
  kind: string;
  actor: string;
  reversalOf: string | null;
  createdAt: string;
};
type Row = {
  id: string;
  date: string;
  kind: string;
  memo: string;
  account: string;
  debit: string;
  credit: string;
  balance: string;
};
type Reports = Record<
  | "statement"
  | "balance"
  | "trial"
  | "cashflow"
  | "ratios"
  | "customers"
  | "suppliers"
  | "checks"
  | "stockRows",
  string[][]
> & {
  accounts: Account[];
  journal: Row[];
  manual: Manual[];
  through: string;
  net: string;
  cash: string;
  ar: string;
  ap: string;
  warnings: string[];
};
type Data = {
  owner: boolean;
  month: string;
  digest: string;
  version: number;
  closed: boolean;
  changed: boolean;
  report: Reports;
  history: {
    month: string;
    action: string;
    reason: string;
    createdAt: string;
    actor: { name: string };
  }[];
};
const today = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" });
const kinds = ["OPENING", "ADJUSTMENT", "CAPITAL", "DRAWINGS", "REVERSAL"];
const line = () => ({
  id: crypto.randomUUID(),
  account: "",
  amount: "",
  side: "DEBIT",
});
function usePost(path: string, done: () => void) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (data: object) => api(path, "POST", data),
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: ["books"] });
      done();
    },
  });
}
function JournalForm({
  data,
  path,
  done,
}: {
  data: Data;
  path: string;
  done: () => void;
}) {
  const [kind, setKind] = useState("ADJUSTMENT");
  const [lines, update] = useState(() => [
    line(),
    { ...line(), side: "CREDIT" },
  ]);
  const [requestId] = useState(() => crypto.randomUUID());
  const save = usePost(path + "/journal", done);
  const detailed = kind === "OPENING" || kind === "ADJUSTMENT";
  const reversible = data.report.manual.filter(
    (j) =>
      !j.reversalOf && !data.report.manual.some((r) => r.reversalOf === j.id),
  );
  const total = (side: string) =>
    lines.reduce(
      (sum, l) => sum + (l.side === side ? (paise(l.amount) ?? 0n) : 0n),
      0n,
    );
  const debit = total("DEBIT"),
    credit = total("CREDIT");
  const invalid =
    detailed &&
    (debit !== credit ||
      new Set(lines.map((l) => l.account)).size !== lines.length ||
      lines.some((l) => !paise(l.amount) || !l.account));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const input = Object.fromEntries(new FormData(e.currentTarget));
        if (!invalid)
          save.mutate({
            ...input,
            requestId,
            kind,
            lines: detailed
              ? lines.map((l) => ({
                  account: l.account,
                  side: l.side,
                  amount: l.amount,
                }))
              : undefined,
          });
      }}
    >
      <div className="fields">
        <label>
          Journal type
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              update([line(), { ...line(), side: "CREDIT" }]);
            }}
          >
            {kinds.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          Posting date
          <input
            type="date"
            name="date"
            min={data.month + "-01"}
            max={data.report.through}
            defaultValue={data.report.through}
            required
          />
        </label>
        <label>
          Reason or reference
          <input name="memo" maxLength={240} required />
        </label>
      </div>
      {detailed ? (
        <>
          {lines.map((l, i) => {
            const change = (v: Partial<typeof l>) =>
              update(lines.map((x) => (x.id === l.id ? { ...x, ...v } : x)));
            return (
              <div key={l.id} className="fields">
                <label>
                  Account {i + 1}
                  <select
                    required
                    value={l.account}
                    onChange={(e) => change({ account: e.target.value })}
                  >
                    <option value="">Choose account</option>
                    {data.report.accounts
                      .filter(
                        (a) =>
                          kind !== "OPENING" ||
                          !["Income", "Expense"].includes(a.type),
                      )
                      .map((a) => (
                        <option key={a.key} value={a.key}>
                          {a.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Side {i + 1}
                  <select
                    value={l.side}
                    onChange={(e) => change({ side: e.target.value })}
                  >
                    <option>DEBIT</option>
                    <option>CREDIT</option>
                  </select>
                </label>
                <label>
                  Amount {i + 1} (₹)
                  <input
                    value={l.amount}
                    inputMode="decimal"
                    required
                    onChange={(e) => change({ amount: e.target.value })}
                  />
                </label>
                {lines.length > 2 && (
                  <button
                    type="button"
                    onClick={() => update(lines.filter((x) => x.id !== l.id))}
                  >
                    Remove line {i + 1}
                  </button>
                )}
              </div>
            );
          })}
          <button
            type="button"
            disabled={lines.length >= 30}
            onClick={() => update([...lines, line()])}
          >
            Add line
          </button>
          <p aria-live="polite">
            Debit {inr(decimal(debit))} · Credit {inr(decimal(credit))}. Use
            each account once and balance both sides.
          </p>
        </>
      ) : kind === "REVERSAL" ? (
        <label>
          Original journal
          <select name="reversalOf" required>
            <option value="">Choose an unreversed entry</option>
            {reversible.map((j) => (
              <option key={j.id} value={j.id}>
                {j.date} · {j.memo} · {j.id.slice(0, 8)}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <div className="fields">
          <label>
            Payment account
            <select name="account">
              <option value="CASH">Cash</option>
              <option value="BANK">Bank and digital</option>
            </select>
          </label>
          <label>
            Amount (₹)
            <input
              name="amount"
              required
              inputMode="decimal"
              pattern="[0-9]{1,26}([.][0-9]{1,2})?"
            />
          </label>
        </div>
      )}
      <label>
        <input type="checkbox" required /> I checked this entry. Corrections
        require a reversal.
      </label>
      {save.error && <p role="alert">{save.error.message}</p>}
      <button className="primary" disabled={invalid || save.isPending}>
        Post journal
      </button>
    </form>
  );
}
function Controls({ data, path }: { data: Data; path: string }) {
  const [editing, set] = useState(false);
  const [message, notify] = useState("");
  const save = usePost(path + "/period", () => notify("Period updated."));
  return (
    <section className="accounts">
      <div className="row">
        <h2>Owner controls</h2>
        {!data.closed && (
          <button
            onClick={() => {
              set(!editing);
              notify("");
            }}
          >
            {editing ? "Cancel journal" : "New journal"}
          </button>
        )}
      </div>
      {message && <p role="status">{message}</p>}
      {editing && !data.closed ? (
        <JournalForm
          data={data}
          path={path}
          done={() => {
            set(false);
            notify("Journal posted.");
          }}
        />
      ) : (
        <details key={data.version}>
          <summary>{data.closed ? "Reopen month" : "Close month"}</summary>
          <p>
            Closing freezes this report and blocks manual postings for the
            month. Operations continue. Review later changes before reopening.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate({
                month: data.month,
                action: data.closed ? "REOPEN" : "CLOSE",
                version: data.version,
                digest: data.digest,
                reason: new FormData(e.currentTarget).get("reason"),
              });
            }}
          >
            <label>
              Reason for period change
              <input name="reason" required maxLength={240} />
            </label>
            {save.error && <p role="alert">{save.error.message}</p>}
            <button disabled={save.isPending}>
              {data.closed ? "Confirm reopening" : "Confirm close"}
            </button>
          </form>
        </details>
      )}
    </section>
  );
}
function Statements({ data }: { data: Data }) {
  const r = data.report;
  const [view, select] = useState("Profit and loss"),
    [account, choose] = useState("CASH");
  const name = (k: string) => r.accounts.find((a) => a.key === k)?.name ?? k;
  const current = r.accounts.find((a) => a.key === account)!;
  const simple = ["Line", "Amount (INR)"];
  const sheets: Sheet[] = [];
  function add(
    title: string,
    headers: string[],
    rows: string[][],
    currency: number[] = [],
  ) {
    sheets.push({ title, headers, rows, currency });
  }
  add("Profit and loss", simple, r.statement, [1]);
  add("Balance sheet", simple, r.balance, [1]);
  add("Cash flow", simple, r.cashflow, [1]);
  add(
    "Trial balance",
    ["Account", "Class", "Debit", "Credit"],
    r.trial,
    [2, 3],
  );
  add(
    "Chart of accounts",
    ["Account", "Class", "Opening", "Closing"],
    r.accounts.map((a) => [a.name, a.type, a.opening, a.closing]),
    [2, 3],
  );
  add(
    "Journal",
    ["Date", "Source", "Reference", "Account", "Debit", "Credit", "Source ID"],
    r.journal.map((j) => [
      j.date,
      j.kind,
      j.memo,
      name(j.account),
      j.debit,
      j.credit,
      j.id,
    ]),
    [4, 5],
  );
  add(
    "General ledger",
    [
      "Date",
      "Account",
      "Source",
      "Reference",
      "Debit",
      "Credit",
      "Running balance",
    ],
    [
      ["", current.name, "Opening", "", "", "", current.opening],
      ...r.journal
        .filter((j) => j.account === account)
        .map((j) => [
          j.date,
          current.name,
          j.kind,
          j.memo,
          j.debit,
          j.credit,
          j.balance,
        ]),
    ],
    [4, 5, 6],
  );
  add(
    "Receivables",
    ["Invoice", "Customer", "Due date", "Open"],
    r.customers,
    [3],
  );
  add(
    "Payables",
    ["Invoice", "Supplier", "Due date", "Open"],
    r.suppliers,
    [3],
  );
  add(
    "Inventory valuation",
    ["SKU", "Product", "Quantity", "Current cost", "Value"],
    r.stockRows,
    [3, 4],
  );
  add("Financial ratios", ["Metric", "Period value"], r.ratios);
  add(
    "Reconciliation",
    ["Control", "Ledger", "Operations", "Difference"],
    r.checks,
    [1, 2, 3],
  );
  add(
    "Manual journal history",
    ["Date", "Owner", "Type", "Reason", "ID", "Reverses", "Recorded (UTC)"],
    r.manual.map((j) => [
      j.date,
      j.actor,
      j.kind,
      j.memo,
      j.id,
      j.reversalOf ?? "",
      j.createdAt,
    ]),
  );
  add(
    "Period history",
    ["Month", "Action", "Owner", "Reason", "Recorded (UTC)"],
    data.history.map((a) => [
      a.month,
      a.action,
      a.actor.name,
      a.reason,
      a.createdAt,
    ]),
  );
  return (
    <>
      <section className="accounts">
        <div className="fields">
          {[
            ["Period result", r.net],
            ["Cash and bank", r.cash],
            ["Receivables", r.ar],
            ["Payables", r.ap],
          ].map(([label, value]) => (
            <div className="book-card" key={label}>
              <small>{label}</small>
              <b>{inr(value)}</b>
            </div>
          ))}
        </div>
        <p>
          {data.closed ? "Closed snapshot" : "Open books"} · Through {r.through}{" "}
          IST
        </p>
        {data.changed && (
          <p role="alert">
            Source records have changed since closing. This statement remains
            frozen. Review before reopening.
          </p>
        )}
        {r.warnings.length > 0 && (
          <details className="book-warning" open>
            <summary>
              Reconciliation · {r.warnings.length} items to review
            </summary>
            {r.warnings.map((w, i) => (
              <p key={i}>{w}</p>
            ))}
          </details>
        )}
        <div className="fields">
          <label>
            Statement
            <select value={view} onChange={(e) => select(e.target.value)}>
              {sheets.map((s) => (
                <option key={s.title}>{s.title}</option>
              ))}
            </select>
          </label>
          {view === "General ledger" && (
            <label>
              Ledger account
              <select value={account} onChange={(e) => choose(e.target.value)}>
                {r.accounts.map((a) => (
                  <option key={a.key} value={a.key}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {["General ledger", "Chart of accounts"].includes(view) && (
          <small>
            Positive balances are debits. Negative balances are credits.
          </small>
        )}
        {view === "Inventory valuation" && (
          <p>
            Product values use current stock and cost for the current month
            only. Check the balance sheet for historical book values.
          </p>
        )}
        {view === "Financial ratios" && (
          <p>
            Monthly figures are not annualized. A dash indicates a nonpositive
            denominator.
          </p>
        )}
        {view === "Profit and loss" && (
          <p>
            Returns and reversals use their event dates. Analytics can differ
            because it updates the original sales period.
          </p>
        )}
      </section>
      <AccountTable
        key={view + account}
        sheet={sheets.find((s) => s.title === view)!}
        month={data.month}
      />
    </>
  );
}
export function Books({ id }: { id: string }) {
  const [month, select] = useState(today().slice(0, 7));
  const path = "/businesses/" + id + "/accounting";
  const { data, error, refetch, isFetching } = useQuery({
    queryKey: ["books", id, month],
    queryFn: () => api<Data>(path + "?month=" + month),
    retry: false,
    gcTime: 0,
  });
  return (
    <>
      <section className="accounts row">
        <label>
          Accounting month
          <input
            type="month"
            min="1900-01"
            max={today().slice(0, 7)}
            value={month}
            onChange={(e) => {
              if (e.target.value) select(e.target.value);
            }}
          />
        </label>
        <button disabled={isFetching} onClick={() => void refetch()}>
          Refresh accounts
        </button>
      </section>
      {error ? (
        <section role="alert">
          {error.message === "forbidden"
            ? "Accounting is available to owners and managers."
            : error.message}
        </section>
      ) : !data ? (
        <section>Preparing statements…</section>
      ) : (
        <>
          <Statements key={month} data={data} />
          {data.owner && <Controls key={month} data={data} path={path} />}
        </>
      )}
    </>
  );
}
export default function Accounting() {
  return (
    <Workspace title="Accounting">
      {(id) => <Books key={id} id={id} />}
    </Workspace>
  );
}
