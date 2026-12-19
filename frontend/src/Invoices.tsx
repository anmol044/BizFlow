import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Printer, Search, X } from "lucide-react";
import {
  collectBillPayment,
  errorMessage,
  getBill,
  getInvoiceSummaryByStaff,
  getInvoiceSummaryByTime,
  invoiceExportUrl,
  listBills,
  listMembers,
  type BillDetail,
  type BillPaymentStatus,
  type ExpenseMethod,
  type PaymentMethod,
  type Role,
} from "./api";
import { formatGstRate, formatInrString, formatPaise, formatQty, parsePaise } from "./gst";
import { ReceiptModal } from "./Billing";

const STATUS_BADGE: Record<BillPaymentStatus, { label: string; cls: string }> = {
  PAID: { label: "Paid", cls: "Paid" },
  PARTIAL: { label: "Partial", cls: "Pending" },
  DUE: { label: "Due", cls: "Credit" },
};

const METHOD_SHORT: Record<PaymentMethod, string> = {
  CASH: "Cash",
  UPI: "UPI",
  DEBIT_CARD: "Debit",
  CREDIT_CARD: "Credit",
  UDHAAR: "Udhaar",
};

const COLLECT_METHODS: Array<[ExpenseMethod, string]> = [
  ["CASH", "Cash"],
  ["UPI", "UPI"],
  ["DEBIT_CARD", "Debit"],
  ["CREDIT_CARD", "Credit"],
];

const ROLE_LABEL: Record<Role, string> = {
  OWNER: "Owner",
  MANAGER: "Manager",
  EMPLOYEE: "Staff",
};

type PresetRange = "TODAY" | "YESTERDAY" | "WEEK" | "MONTH" | "CUSTOM";
type ActiveTab = "ALL" | "STAFF" | "TIME";
type GroupBy = "day" | "week" | "month" | "slot";

function istDateString(offsetDays = 0) {
  const shifted = new Date(Date.now() + 5.5 * 3600000 + offsetDays * 86400000);
  return shifted.toISOString().slice(0, 10);
}

function istMonthStart() {
  const shifted = new Date(Date.now() + 5.5 * 3600000);
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

function makeRequestId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "col-" + Date.now() + "-" + Math.random().toString(36).slice(2, 12);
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

function InvoiceDetailDrawer({
  businessId,
  billId,
  isManager,
  onClose,
  onPrint,
  onCollected,
}: {
  businessId: string;
  billId: string;
  isManager: boolean;
  onClose: () => void;
  onPrint: (bill: BillDetail) => void;
  onCollected: (msg: string) => Promise<void>;
}) {
  const queryClient = useQueryClient();
  const [collectOpen, setCollectOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<ExpenseMethod>("CASH");
  const [note, setNote] = useState("");
  const [requestId, setRequestId] = useState(makeRequestId);
  const [collectError, setCollectError] = useState("");

  const detailQuery = useQuery({
    queryKey: ["bill-detail", businessId, billId],
    queryFn: () => getBill(businessId, billId),
  });

  const bill = detailQuery.data;
  const duePaise = bill ? (parsePaise(bill.amountDue) ?? 0n) : 0n;

  const collectMutation = useMutation({
    mutationFn: () =>
      collectBillPayment(businessId, billId, {
        clientRequestId: requestId,
        amount: amount.trim(),
        paymentMethod: method,
        note: note.trim() || null,
      }),
    onSuccess: async (res) => {
      setCollectError("");
      setCollectOpen(false);
      setNote("");
      setRequestId(makeRequestId());
      await queryClient.invalidateQueries({
        queryKey: ["bill-detail", businessId, billId],
      });
      await onCollected(
        `Collected ${formatInrString(res.entry.amount)}. Remaining customer balance: ${formatInrString(res.customer.currentBalance)}.`,
      );
    },
    onError: (err) => setCollectError(errorMessage(err)),
  });

  return (
    <div className="drawer-backdrop" role="presentation" onClick={onClose}>
      <aside
        className="side-drawer side-drawer-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="invoice-drawer-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row mb-3">
          <div>
            <h2 id="invoice-drawer-title">{bill?.billNumber ?? "Invoice"}</h2>
            {bill && <small>{formatIstDateTime(bill.createdAt)} IST</small>}
          </div>
          <div className="row gap-2">
            {bill && (
              <span className={STATUS_BADGE[bill.paymentStatus].cls}>
                {STATUS_BADGE[bill.paymentStatus].label}
              </span>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              aria-label="Close drawer"
              onClick={onClose}
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {detailQuery.isLoading ? (
          <p>Loading invoice…</p>
        ) : detailQuery.isError || !bill ? (
          <p className="alert alert-error">Could not load invoice details.</p>
        ) : (
          <div className="drawer-body">
            <div className="sub-card">
              <div className="row">
                <div>
                  <small>Billed By</small>
                  <div>
                    <strong>{bill.billedBy.name}</strong> ({ROLE_LABEL[bill.billedBy.role]})
                  </div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <small>Billed To</small>
                  <div>
                    <strong>{bill.customer?.name ?? "Walk-in"}</strong>
                  </div>
                  {bill.customer?.phone && (
                    <div className="meta-line">{bill.customer.phone}</div>
                  )}
                </div>
              </div>
            </div>

            <div className="overflow-auto" tabIndex={0}>
              <table aria-label="Invoice items">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Qty</th>
                    <th>Rate</th>
                    <th>GST</th>
                    <th>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {bill.items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <strong>
                          {item.brandSnapshot ? `${item.brandSnapshot} ` : ""}
                          {item.productNameSnapshot}
                        </strong>
                        {(parsePaise(item.lineDiscountAmount) ?? 0n) > 0n && (
                          <div className="meta-line">
                            Disc -{formatInrString(item.lineDiscountAmount)}
                          </div>
                        )}
                      </td>
                      <td>{formatQty(item.qty, item.baseUnitSnapshot)}</td>
                      <td>{formatInrString(item.unitPriceSnapshot)}</td>
                      <td>
                        {formatGstRate(item.gstRatePctSnapshot)}
                        <div className="meta-line">
                          {formatInrString(item.lineGstAmount)}
                        </div>
                      </td>
                      <td>
                        <strong>{formatInrString(item.lineTotal)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="totals-box">
              <div className="row">
                <span>Subtotal</span>
                <span>{formatInrString(bill.subtotal)}</span>
              </div>
              {(parsePaise(bill.discountAmount) ?? 0n) > 0n && (
                <div className="row">
                  <span>Discount</span>
                  <span>-{formatInrString(bill.discountAmount)}</span>
                </div>
              )}
              <div className="row">
                <span>Total GST</span>
                <span>{formatInrString(bill.totalGst)}</span>
              </div>
              <div className="row grand-row">
                <span>Grand Total</span>
                <span>{formatInrString(bill.grandTotal)}</span>
              </div>
              <div className="row meta-line">
                <span>Paid {formatInrString(bill.amountPaid)}</span>
                <span>Due {formatInrString(bill.amountDue)}</span>
              </div>
              {isManager && bill.estimatedMargin !== undefined && (
                <div className="row meta-line">
                  <span>
                    Est. Margin{bill.marginPartial ? " (partial cost data)" : ""}
                  </span>
                  <strong>{formatInrString(bill.estimatedMargin)}</strong>
                </div>
              )}
            </div>

            <div>
              <h3 className="pos-title mb-2">Payments &amp; Settlements</h3>
              <div className="timeline">
                {bill.payments.map((p) => (
                  <div className="timeline-row" key={p.id}>
                    <div>
                      <strong>
                        Checkout · {METHOD_SHORT[p.method]}
                        {p.reference ? ` (${p.reference})` : ""}
                      </strong>
                      <div className="meta-line">
                        {formatIstDateTime(p.createdAt)} IST
                      </div>
                    </div>
                    <strong>{formatInrString(p.amount)}</strong>
                  </div>
                ))}
                {bill.settlements.map((s) => (
                  <div className="timeline-row" key={s.id}>
                    <div>
                      <strong>
                        Settled later ·{" "}
                        {s.paymentMethod ? METHOD_SHORT[s.paymentMethod] : "Payment"}
                      </strong>
                      <div className="meta-line">
                        {formatIstDateTime(s.collectedAt)} IST ·{" "}
                        {s.collectedBy.name}
                        {s.note ? ` · ${s.note}` : ""}
                      </div>
                    </div>
                    <strong className="text-ok">
                      +{formatInrString(s.amount)}
                    </strong>
                  </div>
                ))}
              </div>
            </div>

            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => onPrint(bill)}
              >
                <Printer size={15} aria-hidden /> Print Receipt
              </button>
              {duePaise > 0n && bill.customer && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    setAmount(bill.amountDue);
                    setCollectError("");
                    setCollectOpen(!collectOpen);
                  }}
                >
                  Collect Due
                </button>
              )}
            </div>

            {collectOpen && (
              <form
                className="sub-card auth-form"
                onSubmit={(e: FormEvent) => {
                  e.preventDefault();
                  setCollectError("");
                  collectMutation.mutate();
                }}
              >
                <label className="field">
                  <span>Amount to collect (₹)</span>
                  <input
                    required
                    type="text"
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </label>
                <div className="chip-group">
                  {COLLECT_METHODS.map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      className={`chip ${method === k ? "chip-active" : ""}`}
                      onClick={() => setMethod(k)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <label className="field">
                  <span>Note (optional)</span>
                  <input
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Cash paid later"
                  />
                </label>
                {collectError && (
                  <p className="alert alert-error" role="alert">
                    {collectError}
                  </p>
                )}
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={collectMutation.isPending}
                >
                  {collectMutation.isPending ? "Saving…" : "Confirm Payment"}
                </button>
              </form>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}

export default function Invoices({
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

  const [tab, setTab] = useState<ActiveTab>("ALL");
  const [preset, setPreset] = useState<PresetRange>("TODAY");
  const [customFrom, setCustomFrom] = useState(() => istDateString(0));
  const [customTo, setCustomTo] = useState(() => istDateString(0));

  const [searchText, setSearchText] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | BillPaymentStatus>("");
  const [methodFilter, setMethodFilter] = useState<"" | PaymentMethod>("");
  const [staffFilter, setStaffFilter] = useState("");
  const [groupBy, setGroupBy] = useState<GroupBy>("day");

  const [selectedBillId, setSelectedBillId] = useState<string | null>(null);
  const [receiptBill, setReceiptBill] = useState<BillDetail | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(searchText.trim()), 180);
    return () => clearTimeout(t);
  }, [searchText]);

  const { from, to } = useMemo(() => {
    if (!isManager) return { from: undefined, to: undefined };
    if (preset === "TODAY") return { from: istDateString(0), to: istDateString(0) };
    if (preset === "YESTERDAY") {
      const y = istDateString(-1);
      return { from: y, to: y };
    }
    if (preset === "WEEK") return { from: istDateString(-6), to: istDateString(0) };
    if (preset === "MONTH") return { from: istMonthStart(), to: istDateString(0) };
    return { from: customFrom, to: customTo };
  }, [customFrom, customTo, isManager, preset]);

  const billsQuery = useQuery({
    queryKey: [
      "invoices",
      businessId,
      from,
      to,
      statusFilter,
      methodFilter,
      staffFilter,
      debouncedQ,
    ],
    queryFn: () =>
      listBills(businessId, {
        from,
        to,
        paymentStatus: statusFilter || undefined,
        method: methodFilter || undefined,
        staffId: isManager && staffFilter ? staffFilter : undefined,
        q: debouncedQ || undefined,
        limit: 100,
      }),
    enabled: !isManager || tab === "ALL",
  });

  const membersQuery = useQuery({
    queryKey: ["members", businessId],
    queryFn: () => listMembers(businessId, 1, 100),
    enabled: isManager,
  });

  const byStaffQuery = useQuery({
    queryKey: ["invoices-by-staff", businessId, from, to, statusFilter],
    queryFn: () =>
      getInvoiceSummaryByStaff(businessId, {
        from,
        to,
        paymentStatus: statusFilter || undefined,
      }),
    enabled: isManager && tab === "STAFF",
  });

  const byTimeQuery = useQuery({
    queryKey: ["invoices-by-time", businessId, from, to, groupBy, staffFilter],
    queryFn: () =>
      getInvoiceSummaryByTime(businessId, {
        from,
        to,
        groupBy,
        staffId: staffFilter || undefined,
      }),
    enabled: isManager && tab === "TIME",
  });

  const maxBucketPaise = useMemo(() => {
    const rows = byTimeQuery.data?.rows ?? [];
    let max = 1n;
    for (const r of rows) {
      const p = parsePaise(r.totalBilled) ?? 0n;
      if (p > max) max = p;
    }
    return max;
  }, [byTimeQuery.data]);

  const refreshAll = async (msg: string) => {
    setNotice(msg);
    await queryClient.invalidateQueries({ queryKey: ["invoices", businessId] });
    await queryClient.invalidateQueries({
      queryKey: ["invoices-by-staff", businessId],
    });
    await queryClient.invalidateQueries({
      queryKey: ["invoices-by-time", businessId],
    });
    await queryClient.invalidateQueries({ queryKey: ["bills", businessId] });
  };

  const summary = billsQuery.data?.summary ?? {
    billCount: 0,
    totalBilled: "0.00",
    totalCollected: "0.00",
    totalDue: "0.00",
    totalGst: "0.00",
  };

  const exportHref = invoiceExportUrl(businessId, {
    from,
    to,
    staffId: staffFilter || undefined,
    paymentStatus: statusFilter || undefined,
    method: methodFilter || undefined,
    q: debouncedQ || undefined,
  });

  return (
    <div className="stack">
      <div className="row flex-wrap">
        <div>
          <h2>{isManager ? "Invoices" : "My Bills Today"}</h2>
          <small>
            {businessName} ·{" "}
            {isManager ? "Collection tracking (IST)" : "Today’s bills you created"}
          </small>
        </div>
        {isManager && (
          <a className="btn btn-secondary btn-sm" href={exportHref} download>
            <Download size={14} aria-hidden /> Export CSV
          </a>
        )}
      </div>

      {isManager && (
        <div className="row flex-wrap gap-2">
          <div className="chip-group" role="group" aria-label="Date range">
            {(
              [
                ["TODAY", "Today"],
                ["YESTERDAY", "Yesterday"],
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

      {isManager && (
        <div className="chip-group" role="tablist" aria-label="Invoice views">
          {(
            [
              ["ALL", "All Invoices"],
              ["STAFF", "By Staff"],
              ["TIME", "By Time"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              className={`chip ${tab === key ? "chip-active" : ""}`}
              onClick={() => setTab(key)}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {notice && (
        <p className="alert alert-ok" role="status">
          {notice}
        </p>
      )}

      {(!isManager || tab === "ALL") && (
        <section>
          <div className="summary-strip mb-4" aria-live="polite">
            <span>
              Bills <strong>{summary.billCount}</strong>
            </span>
            <span>
              Total Billed <strong>{formatInrString(summary.totalBilled)}</strong>
            </span>
            <span>
              Collected{" "}
              <strong className="text-ok">
                {formatInrString(summary.totalCollected)}
              </strong>
            </span>
            <span>
              Still Due{" "}
              <strong
                className={
                  (parsePaise(summary.totalDue) ?? 0n) > 0n ? "text-err" : ""
                }
              >
                {formatInrString(summary.totalDue)}
              </strong>
            </span>
          </div>

          <div className="inv-toolbar mb-3">
            <div className="search-bar">
              <Search size={15} aria-hidden />
              <input
                type="search"
                aria-label="Search invoices"
                placeholder="Bill #, customer, phone, staff…"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
              />
            </div>
            <select
              aria-label="Payment status filter"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as "" | BillPaymentStatus)
              }
            >
              <option value="">All statuses</option>
              <option value="PAID">Paid</option>
              <option value="PARTIAL">Partial</option>
              <option value="DUE">Due</option>
            </select>
            <select
              aria-label="Payment method filter"
              value={methodFilter}
              onChange={(e) =>
                setMethodFilter(e.target.value as "" | PaymentMethod)
              }
            >
              <option value="">All methods</option>
              <option value="CASH">Cash</option>
              <option value="UPI">UPI</option>
              <option value="DEBIT_CARD">Debit Card</option>
              <option value="CREDIT_CARD">Credit Card</option>
              <option value="UDHAAR">Udhaar</option>
            </select>
            {isManager && (
              <select
                aria-label="Staff filter"
                value={staffFilter}
                onChange={(e) => setStaffFilter(e.target.value)}
              >
                <option value="">All staff</option>
                {membersQuery.data?.map((m) => (
                  <option key={m.user.id} value={m.user.id}>
                    {m.user.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {billsQuery.isLoading ? (
            <p>Loading invoices…</p>
          ) : billsQuery.isError ? (
            <p className="alert alert-error">Could not load invoices.</p>
          ) : !billsQuery.data?.bills.length ? (
            <p className="empty-box">No invoices found for this filter.</p>
          ) : (
            <div className="overflow-auto" tabIndex={0}>
              <table aria-label="Invoices">
                <thead>
                  <tr>
                    <th>Bill # &amp; Time</th>
                    <th>Billed By</th>
                    <th>Billed To</th>
                    <th>Amount</th>
                    <th>Mode</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {billsQuery.data.bills.map((b) => (
                    <tr
                      key={b.id}
                      className="clickable-row"
                      onClick={() => setSelectedBillId(b.id)}
                    >
                      <td>
                        <strong>{b.billNumber}</strong>
                        <div className="meta-line">
                          {formatIstDateTime(b.createdAt)}
                        </div>
                      </td>
                      <td>
                        {b.billedBy.name}
                        <div className="meta-line">
                          {ROLE_LABEL[b.billedBy.role]}
                        </div>
                      </td>
                      <td>{b.customer?.name ?? "Walk-in"}</td>
                      <td>
                        <strong>{formatInrString(b.grandTotal)}</strong>
                        {b.paymentStatus === "PARTIAL" && (
                          <div className="meta-line">
                            Paid {formatInrString(b.amountPaid)} · Due{" "}
                            {formatInrString(b.amountDue)}
                          </div>
                        )}
                      </td>
                      <td>
                        {b.paymentMethods.map((m) => METHOD_SHORT[m]).join(" + ")}
                      </td>
                      <td>
                        <span className={STATUS_BADGE[b.paymentStatus].cls}>
                          {STATUS_BADGE[b.paymentStatus].label}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {isManager && tab === "STAFF" && (
        <section aria-labelledby="by-staff-heading">
          <h3 id="by-staff-heading" className="pos-title mb-3">
            By Staff
          </h3>
          {byStaffQuery.isLoading ? (
            <p>Loading staff breakdown…</p>
          ) : byStaffQuery.isError ? (
            <p className="alert alert-error">Could not load staff summary.</p>
          ) : !byStaffQuery.data?.rows.length ? (
            <p className="empty-box">No bills in this date range.</p>
          ) : (
            <div className="overflow-auto" tabIndex={0}>
              <table aria-label="Invoices by staff">
                <thead>
                  <tr>
                    <th>Staff</th>
                    <th>Bills</th>
                    <th>Total Billed</th>
                    <th>Collected</th>
                    <th>Still Due</th>
                  </tr>
                </thead>
                <tbody>
                  {byStaffQuery.data.rows.map((r) => {
                    const cardTotal =
                      (parsePaise(r.debitCardTotal) ?? 0n) +
                      (parsePaise(r.creditCardTotal) ?? 0n);
                    return (
                      <tr
                        key={r.staffId}
                        className="clickable-row"
                        onClick={() => {
                          setStaffFilter(r.staffId);
                          setTab("ALL");
                        }}
                      >
                        <td>
                          <strong>{r.name}</strong>{" "}
                          <small>({ROLE_LABEL[r.role]})</small>
                          <div className="meta-line">
                            Cash {formatInrString(r.cashTotal)} · UPI{" "}
                            {formatInrString(r.upiTotal)} · Card{" "}
                            {formatPaise(cardTotal)} · Udhaar{" "}
                            {formatInrString(r.udhaarIssued)}
                          </div>
                        </td>
                        <td>{r.billCount}</td>
                        <td>
                          <strong>{formatInrString(r.totalBilled)}</strong>
                        </td>
                        <td className="text-ok">
                          {formatInrString(r.totalCollected)}
                        </td>
                        <td
                          className={
                            (parsePaise(r.totalDue) ?? 0n) > 0n
                              ? "text-err"
                              : ""
                          }
                        >
                          {formatInrString(r.totalDue)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {isManager && tab === "TIME" && (
        <section aria-labelledby="by-time-heading">
          <div className="row flex-wrap mb-3">
            <h3 id="by-time-heading" className="pos-title">
              By Time
            </h3>
            <div className="chip-group" role="group" aria-label="Time grouping">
              {(
                [
                  ["day", "By Day"],
                  ["week", "By Week"],
                  ["month", "By Month"],
                  ["slot", "Time of Day"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  className={`chip ${groupBy === k ? "chip-active" : ""}`}
                  onClick={() => setGroupBy(k)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {byTimeQuery.isLoading ? (
            <p>Loading time breakdown…</p>
          ) : byTimeQuery.isError ? (
            <p className="alert alert-error">Could not load time summary.</p>
          ) : !byTimeQuery.data?.rows.length ? (
            <p className="empty-box">No bills in this date range.</p>
          ) : (
            <div className="overflow-auto" tabIndex={0}>
              <table aria-label="Invoices by time">
                <thead>
                  <tr>
                    <th>Period / Slot</th>
                    <th>Bills</th>
                    <th>Total Billed</th>
                    <th>Collected</th>
                    <th>Still Due</th>
                  </tr>
                </thead>
                <tbody>
                  {byTimeQuery.data.rows.map((r) => {
                    const billed = parsePaise(r.totalBilled) ?? 0n;
                    const widthPct = Math.round(
                      Number((billed * 100n) / maxBucketPaise),
                    );
                    const drillable = groupBy === "day";
                    return (
                      <tr
                        key={r.bucketKey}
                        className={drillable ? "clickable-row" : ""}
                        onClick={
                          drillable
                            ? () => {
                                setPreset("CUSTOM");
                                setCustomFrom(r.bucketKey);
                                setCustomTo(r.bucketKey);
                                setTab("ALL");
                              }
                            : undefined
                        }
                      >
                        <td>
                          <strong>{r.label}</strong>
                          <div className="mini-bar">
                            <div
                              className="mini-bar-fill"
                              style={{ width: `${widthPct}%` }}
                            />
                          </div>
                        </td>
                        <td>{r.billCount}</td>
                        <td>
                          <strong>{formatInrString(r.totalBilled)}</strong>
                        </td>
                        <td className="text-ok">
                          {formatInrString(r.totalCollected)}
                        </td>
                        <td
                          className={
                            (parsePaise(r.totalDue) ?? 0n) > 0n
                              ? "text-err"
                              : ""
                          }
                        >
                          {formatInrString(r.totalDue)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {selectedBillId && (
        <InvoiceDetailDrawer
          businessId={businessId}
          billId={selectedBillId}
          isManager={isManager}
          onClose={() => setSelectedBillId(null)}
          onPrint={(bill) => setReceiptBill(bill)}
          onCollected={refreshAll}
        />
      )}

      {receiptBill && (
        <ReceiptModal
          bill={receiptBill}
          onClose={() => setReceiptBill(null)}
        />
      )}
    </div>
  );
}
