import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createExpense,
  errorMessage,
  listExpenses,
  voidExpense,
  type ExpenseCategory,
  type ExpenseMethod,
  type Role,
} from "./api";
import { formatInrString } from "./gst";

const CATEGORIES: Array<[ExpenseCategory, string]> = [
  ["TEA_SNACKS", "Tea & Snacks"],
  ["UTILITIES", "Utilities"],
  ["DELIVERY", "Delivery"],
  ["SUPPLIES", "Supplies"],
  ["MAINTENANCE", "Maintenance"],
  ["STAFF_ADVANCE", "Staff Advance"],
  ["OTHER", "Other"],
];

const CATEGORY_LABEL = Object.fromEntries(CATEGORIES) as Record<
  ExpenseCategory,
  string
>;

const METHODS: Array<[ExpenseMethod, string]> = [
  ["CASH", "Cash"],
  ["UPI", "UPI"],
  ["DEBIT_CARD", "Debit"],
  ["CREDIT_CARD", "Credit"],
];

const METHOD_LABEL = Object.fromEntries(METHODS) as Record<
  ExpenseMethod,
  string
>;

function makeRequestId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "exp-" + Date.now() + "-" + Math.random().toString(36).slice(2, 12);
}

function todayIsoIST(offsetDays = 0) {
  const shifted = new Date(Date.now() + 5.5 * 3600000 + offsetDays * 86400000);
  return shifted.toISOString().slice(0, 10);
}

type RangeMode = "TODAY" | "WEEK" | "CUSTOM";

export default function Expenses({
  businessId,
  businessName,
  role,
}: {
  businessId: string;
  businessName: string;
  role: Role;
}) {
  const isManager = role !== "EMPLOYEE";
  const queryClient = useQueryClient();

  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<ExpenseCategory>("TEA_SNACKS");
  const [paymentMethod, setPaymentMethod] = useState<ExpenseMethod>("CASH");
  const [note, setNote] = useState("");
  const [requestId, setRequestId] = useState(makeRequestId);
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");

  const [rangeMode, setRangeMode] = useState<RangeMode>("TODAY");
  const [customFrom, setCustomFrom] = useState(() => todayIsoIST(0));
  const [customTo, setCustomTo] = useState(() => todayIsoIST(0));

  const [voidTargetId, setVoidTargetId] = useState<string | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidError, setVoidError] = useState("");

  const from =
    !isManager
      ? undefined
      : rangeMode === "TODAY"
        ? todayIsoIST(0)
        : rangeMode === "WEEK"
          ? todayIsoIST(-6)
          : customFrom;
  const to =
    !isManager
      ? undefined
      : rangeMode === "CUSTOM"
        ? customTo
        : todayIsoIST(0);

  const expensesQuery = useQuery({
    queryKey: ["expenses", businessId, isManager ? from : "today", isManager ? to : "today"],
    queryFn: () =>
      listExpenses(businessId, {
        from,
        to,
        includeVoided: true,
      }),
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["expenses", businessId] });

  const createMutation = useMutation({
    mutationFn: () =>
      createExpense(businessId, {
        clientRequestId: requestId,
        amount: amount.trim(),
        category,
        paymentMethod,
        note: note.trim() || null,
      }),
    onSuccess: async () => {
      setAmount("");
      setNote("");
      setFormError("");
      setNotice("Expense added.");
      setRequestId(makeRequestId());
      await invalidate();
    },
    onError: (err) => {
      setNotice("");
      setFormError(errorMessage(err));
    },
  });

  const voidMutation = useMutation({
    mutationFn: (vars: { id: string; reason: string }) =>
      voidExpense(businessId, vars.id, vars.reason),
    onSuccess: async () => {
      setVoidTargetId(null);
      setVoidReason("");
      setVoidError("");
      setNotice("Expense marked as voided.");
      await invalidate();
    },
    onError: (err) => setVoidError(errorMessage(err)),
  });

  const summary = expensesQuery.data?.summary ?? {
    totalAmount: "0.00",
    cashTotal: "0.00",
    digitalTotal: "0.00",
    count: 0,
  };

  return (
    <div className="stack">
      <div className="row flex-wrap">
        <div>
          <h2>Daily Expenses</h2>
          <small>
            {businessName} ·{" "}
            {isManager ? "Track and review shop outflows." : "Today’s entries."}
          </small>
        </div>
        <div className="summary-strip" aria-live="polite">
          <span>
            Total <strong>{formatInrString(summary.totalAmount)}</strong>
          </span>
          <span>
            Cash Out <strong>{formatInrString(summary.cashTotal)}</strong>
          </span>
          <span>
            Digital Out <strong>{formatInrString(summary.digitalTotal)}</strong>
          </span>
        </div>
      </div>

      <section aria-labelledby="quick-expense-heading">
        <h3 id="quick-expense-heading" className="pos-title mb-3">
          Quick Add Expense
        </h3>
        <form
          className="inv-form"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            setFormError("");
            setNotice("");
            createMutation.mutate();
          }}
        >
          <label className="field">
            <span>Amount (₹)</span>
            <input
              required
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="120.00"
            />
          </label>
          <label className="field">
            <span>Category</span>
            <select
              aria-label="Expense category"
              value={category}
              onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
            >
              {CATEGORIES.map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <div className="field field-full">
            <span>Paid via</span>
            <div className="chip-group">
              {METHODS.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`chip ${paymentMethod === key ? "chip-active" : ""}`}
                  onClick={() => setPaymentMethod(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <label className="field field-full">
            <span>Note (optional)</span>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Tea for staff / rickshaw delivery"
            />
          </label>
          {formError && (
            <p className="alert alert-error field-full" role="alert">
              {formError}
            </p>
          )}
          {notice && (
            <p className="alert alert-ok field-full" role="status">
              {notice}
            </p>
          )}
          <div className="field-full">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={createMutation.isPending}
            >
              {createMutation.isPending ? "Adding…" : "Add Expense"}
            </button>
          </div>
        </form>
      </section>

      <section aria-labelledby="expense-list-heading">
        <div className="row flex-wrap mb-3">
          <h3 id="expense-list-heading" className="pos-title">
            Entries
          </h3>
          {isManager && (
            <div className="row flex-wrap gap-2">
              <div className="chip-group" role="group" aria-label="Date range">
                {(
                  [
                    ["TODAY", "Today"],
                    ["WEEK", "7 Days"],
                    ["CUSTOM", "Custom"],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    className={`chip ${rangeMode === mode ? "chip-active" : ""}`}
                    onClick={() => setRangeMode(mode)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {rangeMode === "CUSTOM" && (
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
        </div>

        {expensesQuery.isLoading ? (
          <p>Loading expenses…</p>
        ) : expensesQuery.isError ? (
          <p className="alert alert-error">Could not load expenses.</p>
        ) : !expensesQuery.data?.expenses.length ? (
          <p className="empty-box">No expenses recorded for this period.</p>
        ) : (
          <div className="overflow-auto" tabIndex={0}>
            <table aria-label="Expenses">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Category</th>
                  <th>Method</th>
                  <th>Added by</th>
                  <th>Amount</th>
                  {isManager && <th />}
                </tr>
              </thead>
              <tbody>
                {expensesQuery.data.expenses.map((exp) => (
                  <tr key={exp.id} className={exp.isVoided ? "row-voided" : ""}>
                    <td>
                      {new Date(exp.incurredAt).toLocaleString("en-IN", {
                        day: "2-digit",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                    <td>
                      <strong>{CATEGORY_LABEL[exp.category]}</strong>
                      {exp.note && <div className="meta-line">{exp.note}</div>}
                      {exp.isVoided && (
                        <div className="meta-line">
                          Voided: {exp.voidReason}
                        </div>
                      )}
                    </td>
                    <td>
                      <span className="role-badge role-EMPLOYEE">
                        {METHOD_LABEL[exp.paymentMethod] ?? exp.paymentMethod}
                      </span>
                    </td>
                    <td>{exp.createdBy.name}</td>
                    <td>
                      <strong className={exp.isVoided ? "strike" : ""}>
                        {formatInrString(exp.amount)}
                      </strong>
                      {exp.isVoided && (
                        <span className="status-muted tax-badge ml-2">
                          Voided
                        </span>
                      )}
                    </td>
                    {isManager && (
                      <td style={{ textAlign: "right" }}>
                        {!exp.isVoided && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              setVoidError("");
                              setVoidReason("");
                              setVoidTargetId(
                                voidTargetId === exp.id ? null : exp.id,
                              );
                            }}
                          >
                            Void
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {isManager && voidTargetId && (
          <form
            className="reset-panel"
            onSubmit={(e) => {
              e.preventDefault();
              setVoidError("");
              voidMutation.mutate({
                id: voidTargetId,
                reason: voidReason.trim(),
              });
            }}
          >
            <h3>Void expense entry</h3>
            <div className="reset-row">
              <label className="field">
                <span>Reason (required)</span>
                <input
                  required
                  maxLength={500}
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  placeholder="Entered twice by mistake"
                />
              </label>
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={voidMutation.isPending}
              >
                Confirm Void
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setVoidTargetId(null)}
              >
                Cancel
              </button>
            </div>
            {voidError && (
              <p className="alert alert-error mt-2" role="alert">
                {voidError}
              </p>
            )}
          </form>
        )}
      </section>
    </div>
  );
}
