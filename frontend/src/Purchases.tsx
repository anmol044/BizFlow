import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Search, Trash2, X } from "lucide-react";
import {
  createPurchase,
  createSupplier,
  errorMessage,
  getPurchase,
  getSupplier,
  listProducts,
  listPurchases,
  listSuppliers,
  paySupplier,
  updateSupplier,
  type BillPaymentStatus,
  type ExpenseMethod,
  type PurchasePaymentMethod,
} from "./api";
import { formatGstRate, formatInrString, formatPaise, parsePaise } from "./gst";

type Tab = "BILLS" | "SUPPLIERS";

const STATUS_BADGE: Record<BillPaymentStatus, { label: string; cls: string }> = {
  PAID: { label: "Paid", cls: "Paid" },
  PARTIAL: { label: "Partial", cls: "Pending" },
  DUE: { label: "Due", cls: "Credit" },
};

const METHOD_OPTIONS: Array<[PurchasePaymentMethod, string]> = [
  ["CASH", "Cash"],
  ["UPI", "UPI"],
  ["DEBIT_CARD", "Debit Card"],
  ["CREDIT_CARD", "Credit Card"],
  ["CREDIT", "Supplier Credit"],
];

const PAY_METHODS: Array<[ExpenseMethod, string]> = [
  ["CASH", "Cash"],
  ["UPI", "UPI"],
  ["DEBIT_CARD", "Debit"],
  ["CREDIT_CARD", "Credit"],
];

function makeReqId(prefix: string) {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function istToday() {
  return new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
}

function formatIstDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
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

function roundDiv(num: bigint, den: bigint): bigint {
  if (den <= 0n) return 0n;
  return (num * 2n + den) / (2n * den);
}

function computeLinePreview(
  qtyStr: string,
  costStr: string,
  gstStr: string,
  inclusive: boolean,
): { taxable: bigint; gst: bigint; total: bigint } | null {
  const qty = Number(qtyStr);
  const cost = Number(costStr);
  const gstPct = Number(gstStr || "0");
  if (
    !Number.isFinite(qty) ||
    qty <= 0 ||
    !Number.isFinite(cost) ||
    cost <= 0 ||
    !Number.isFinite(gstPct) ||
    gstPct < 0 ||
    gstPct > 100
  ) {
    return null;
  }
  // Scaled integer approximation for live preview (server Decimal is source of truth).
  const rawPaise = BigInt(Math.round(qty * cost * 100));
  const rateBp = BigInt(Math.round(gstPct * 100));
  if (inclusive) {
    const taxable = roundDiv(rawPaise * 10000n, 10000n + rateBp);
    return { taxable, gst: rawPaise - taxable, total: rawPaise };
  }
  const gst = roundDiv(rawPaise * rateBp, 10000n);
  return { taxable: rawPaise, gst, total: rawPaise + gst };
}

interface DraftLine {
  id: string;
  storeProductId: string;
  qty: string;
  unitCost: string;
  costIsTaxInclusive: boolean;
  gstRatePct: string;
}

interface DraftPayment {
  id: string;
  method: PurchasePaymentMethod;
  amount: string;
}

function RecordPurchaseModal({
  businessId,
  onClose,
  onSaved,
}: {
  businessId: string;
  onClose: () => void;
  onSaved: (msg: string) => Promise<void>;
}) {
  const productsQuery = useQuery({
    queryKey: ["products", businessId, "purchase-picker"],
    queryFn: () => listProducts(businessId, {}),
  });
  const suppliersQuery = useQuery({
    queryKey: ["suppliers", businessId, "picker"],
    queryFn: () => listSuppliers(businessId, {}),
  });

  const [supplierId, setSupplierId] = useState("");
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(istToday);
  const [freightAmount, setFreightAmount] = useState("0");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([
    {
      id: makeReqId("line"),
      storeProductId: "",
      qty: "1",
      unitCost: "",
      costIsTaxInclusive: false,
      gstRatePct: "0",
    },
  ]);
  const [payments, setPayments] = useState<DraftPayment[]>([
    { id: makeReqId("pay"), method: "CASH", amount: "" },
  ]);
  const [requestId, setRequestId] = useState(() => makeReqId("pur"));
  const [error, setError] = useState("");

  const preview = useMemo(() => {
    let taxable = 0n;
    let gst = 0n;
    let itemTotal = 0n;
    let validLines = true;
    for (const l of lines) {
      if (!l.storeProductId) {
        validLines = false;
        continue;
      }
      const p = computeLinePreview(
        l.qty,
        l.unitCost,
        l.gstRatePct,
        l.costIsTaxInclusive,
      );
      if (!p) {
        validLines = false;
        continue;
      }
      taxable += p.taxable;
      gst += p.gst;
      itemTotal += p.total;
    }
    const freight = parsePaise(freightAmount.trim() || "0") ?? 0n;
    const grand = itemTotal + freight;
    let paid = 0n;
    let hasCredit = false;
    for (const pay of payments) {
      const amt = parsePaise(pay.amount.trim() || "0");
      if (amt !== null && amt > 0n) paid += amt;
      if (pay.method === "CREDIT" && amt !== null && amt > 0n) hasCredit = true;
    }
    return {
      taxable,
      gst,
      freight,
      grand,
      paid,
      remaining: grand - paid,
      validLines,
      hasCredit,
    };
  }, [freightAmount, lines, payments]);

  const mutation = useMutation({
    mutationFn: () =>
      createPurchase(businessId, {
        clientRequestId: requestId,
        supplierId: supplierId || null,
        supplierInvoiceNo: supplierInvoiceNo.trim() || null,
        purchaseDate,
        freightAmount: freightAmount.trim() || "0",
        note: note.trim() || null,
        items: lines.map((l) => ({
          storeProductId: l.storeProductId,
          qty: l.qty.trim(),
          unitCost: l.unitCost.trim(),
          costIsTaxInclusive: l.costIsTaxInclusive,
          gstRatePct: l.gstRatePct.trim() || "0",
        })),
        payments: payments
          .filter((p) => (parsePaise(p.amount.trim() || "0") ?? 0n) > 0n)
          .map((p) => ({ method: p.method, amount: p.amount.trim() })),
      }),
    onSuccess: async (res) => {
      setRequestId(makeReqId("pur"));
      await onSaved(`Recorded purchase ${res.purchaseNumber} (${formatInrString(res.grandTotal)}).`);
    },
    onError: (err) => setError(errorMessage(err)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (!preview.validLines || preview.grand <= 0n) {
      setError("Pick a product and enter valid quantity and cost on every line.");
      return;
    }
    if (preview.remaining !== 0n) {
      setError(
        `Payments must equal Grand Total (${formatPaise(preview.grand)}).`,
      );
      return;
    }
    if (preview.hasCredit && !supplierId) {
      setError("Select a supplier when paying with Supplier Credit.");
      return;
    }
    mutation.mutate();
  };

  const products = productsQuery.data ?? [];
  const suppliers = suppliersQuery.data?.suppliers ?? [];

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal-card modal-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="record-purchase-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row mb-3">
          <h2 id="record-purchase-title">Record Purchase</h2>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            aria-label="Close"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <p className="helper-note mb-3">
          Adding stock goes into Inventory (Asset). Cost moves to Expense (COGS)
          automatically when items sell.
        </p>

        <form className="auth-form" onSubmit={submit}>
          <div className="inv-form">
            <label className="field">
              <span>Supplier</span>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
              >
                <option value="">Walk-in / Unspecified</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Supplier Bill # (optional)</span>
              <input
                value={supplierInvoiceNo}
                onChange={(e) => setSupplierInvoiceNo(e.target.value)}
                placeholder="e.g. WH-2041"
              />
            </label>
            <label className="field">
              <span>Purchase Date</span>
              <input
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
              />
            </label>
            <label className="field">
              <span>Freight / Delivery (₹)</span>
              <input
                type="text"
                inputMode="decimal"
                value={freightAmount}
                onChange={(e) => setFreightAmount(e.target.value)}
              />
            </label>
          </div>

          <div className="stack" style={{ gap: 8 }}>
            <div className="row">
              <strong>Items</strong>
              <button
                type="button"
                className="chip"
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    {
                      id: makeReqId("line"),
                      storeProductId: "",
                      qty: "1",
                      unitCost: "",
                      costIsTaxInclusive: false,
                      gstRatePct: "0",
                    },
                  ])
                }
              >
                <Plus size={13} aria-hidden /> Add item
              </button>
            </div>
            {lines.map((line, idx) => (
              <div className="purchase-line" key={line.id}>
                <select
                  aria-label={`Product line ${idx + 1}`}
                  value={line.storeProductId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    const prod = products.find((p) => p.id === pid);
                    setLines((prev) =>
                      prev.map((l) =>
                        l.id === line.id
                          ? {
                              ...l,
                              storeProductId: pid,
                              gstRatePct: prod ? prod.gstRatePct : l.gstRatePct,
                              unitCost:
                                l.unitCost || prod?.lastPurchasePrice || "",
                            }
                          : l,
                      ),
                    );
                  }}
                >
                  <option value="">Select product…</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.brand ? `${p.brand} ` : ""}
                      {p.name}
                      {p.packLabel ? ` (${p.packLabel})` : ""}
                    </option>
                  ))}
                </select>
                <input
                  aria-label={`Qty line ${idx + 1}`}
                  placeholder="Qty"
                  inputMode="decimal"
                  value={line.qty}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((l) =>
                        l.id === line.id ? { ...l, qty: e.target.value } : l,
                      ),
                    )
                  }
                />
                <input
                  aria-label={`Unit cost line ${idx + 1}`}
                  placeholder="Unit cost"
                  inputMode="decimal"
                  value={line.unitCost}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((l) =>
                        l.id === line.id
                          ? { ...l, unitCost: e.target.value }
                          : l,
                      ),
                    )
                  }
                />
                <input
                  aria-label={`GST % line ${idx + 1}`}
                  placeholder="GST %"
                  inputMode="decimal"
                  value={line.gstRatePct}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((l) =>
                        l.id === line.id
                          ? { ...l, gstRatePct: e.target.value }
                          : l,
                      ),
                    )
                  }
                />
                <button
                  type="button"
                  className={`chip chip-sm ${line.costIsTaxInclusive ? "chip-active" : ""}`}
                  onClick={() =>
                    setLines((prev) =>
                      prev.map((l) =>
                        l.id === line.id
                          ? { ...l, costIsTaxInclusive: !l.costIsTaxInclusive }
                          : l,
                      ),
                    )
                  }
                >
                  {line.costIsTaxInclusive ? "Incl. GST" : "Excl. GST"}
                </button>
                {lines.length > 1 && (
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="Remove item"
                    onClick={() =>
                      setLines((prev) => prev.filter((l) => l.id !== line.id))
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="totals-box">
            <div className="row">
              <span>Taxable Value</span>
              <span>{formatPaise(preview.taxable)}</span>
            </div>
            <div className="row">
              <span>Input GST</span>
              <span>{formatPaise(preview.gst)}</span>
            </div>
            {preview.freight > 0n && (
              <div className="row">
                <span>Freight</span>
                <span>{formatPaise(preview.freight)}</span>
              </div>
            )}
            <div className="row grand-row">
              <span>Grand Total</span>
              <span>{formatPaise(preview.grand)}</span>
            </div>
          </div>

          <div className="stack" style={{ gap: 8 }}>
            <div className="row">
              <strong>Payments</strong>
              <div className="chip-group">
                <button
                  type="button"
                  className="chip chip-sm"
                  onClick={() =>
                    setPayments((prev) => [
                      ...prev,
                      { id: makeReqId("pay"), method: "CREDIT", amount: "" },
                    ])
                  }
                >
                  + Split
                </button>
              </div>
            </div>
            {payments.map((pay) => (
              <div className="payment-row" key={pay.id}>
                <select
                  aria-label="Payment method"
                  value={pay.method}
                  onChange={(e) =>
                    setPayments((prev) =>
                      prev.map((p) =>
                        p.id === pay.id
                          ? {
                              ...p,
                              method: e.target.value as PurchasePaymentMethod,
                            }
                          : p,
                      ),
                    )
                  }
                >
                  {METHOD_OPTIONS.map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
                <input
                  aria-label="Payment amount"
                  placeholder="Amount"
                  inputMode="decimal"
                  value={pay.amount}
                  onChange={(e) =>
                    setPayments((prev) =>
                      prev.map((p) =>
                        p.id === pay.id ? { ...p, amount: e.target.value } : p,
                      ),
                    )
                  }
                />
                <button
                  type="button"
                  className="chip chip-sm"
                  onClick={() => {
                    const other = preview.paid - (parsePaise(pay.amount || "0") ?? 0n);
                    const rem = preview.grand - other;
                    if (rem > 0n) {
                      const val = (Number(rem) / 100).toFixed(2);
                      setPayments((prev) =>
                        prev.map((p) =>
                          p.id === pay.id ? { ...p, amount: val } : p,
                        ),
                      );
                    }
                  }}
                >
                  Fill remaining
                </button>
                {payments.length > 1 && (
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="Remove payment"
                    onClick={() =>
                      setPayments((prev) => prev.filter((p) => p.id !== pay.id))
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
            <div className="meta-line">
              Remaining:{" "}
              <strong className={preview.remaining === 0n ? "text-ok" : "text-err"}>
                {formatPaise(preview.remaining)}
              </strong>
            </div>
          </div>

          <label className="field">
            <span>Note (optional)</span>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Wholesale delivery"
            />
          </label>

          {error && (
            <p className="alert alert-error" role="alert">
              {error}
            </p>
          )}
          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={mutation.isPending}
            >
              {mutation.isPending ? "Saving…" : "Save Purchase"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function SupplierDrawer({
  businessId,
  supplierId,
  onClose,
  onChanged,
}: {
  businessId: string;
  supplierId: string;
  onClose: () => void;
  onChanged: (msg: string) => Promise<void>;
}) {
  const queryClient = useQueryClient();
  const detailQuery = useQuery({
    queryKey: ["supplier-detail", businessId, supplierId],
    queryFn: () => getSupplier(businessId, supplierId),
  });
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<ExpenseMethod>("UPI");
  const [note, setNote] = useState("");
  const [requestId, setRequestId] = useState(() => makeReqId("spay"));
  const [error, setError] = useState("");

  const supplier = detailQuery.data?.supplier;
  const payablePaise = supplier ? (parsePaise(supplier.currentPayable) ?? 0n) : 0n;

  const payMutation = useMutation({
    mutationFn: () =>
      paySupplier(businessId, supplierId, {
        clientRequestId: requestId,
        amount: amount.trim(),
        paymentMethod: method,
        note: note.trim() || null,
      }),
    onSuccess: async (res) => {
      setError("");
      setAmount("");
      setNote("");
      setRequestId(makeReqId("spay"));
      await queryClient.invalidateQueries({
        queryKey: ["supplier-detail", businessId, supplierId],
      });
      await onChanged(
        `Paid ${formatInrString(res.entry.amount)} to ${res.supplier.name}. Remaining payable: ${formatInrString(res.supplier.currentPayable)}.`,
      );
    },
    onError: (err) => setError(errorMessage(err)),
  });

  const deactivateMutation = useMutation({
    mutationFn: () => updateSupplier(businessId, supplierId, { isActive: false }),
    onSuccess: async () => {
      await onChanged("Supplier deactivated.");
      onClose();
    },
    onError: (err) => setError(errorMessage(err)),
  });

  return (
    <div className="drawer-backdrop" role="presentation" onClick={onClose}>
      <aside
        className="side-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="supplier-drawer-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row mb-3">
          <div>
            <h2 id="supplier-drawer-title">{supplier?.name ?? "Supplier"}</h2>
            {supplier?.phone && <small>{supplier.phone}</small>}
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            aria-label="Close drawer"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        {detailQuery.isLoading ? (
          <p>Loading…</p>
        ) : !supplier ? (
          <p className="alert alert-error">Could not load supplier.</p>
        ) : (
          <div className="drawer-body">
            <div className="balance-card">
              <small>Pending Payable</small>
              <strong>{formatInrString(supplier.currentPayable)}</strong>
              {supplier.gstin && (
                <span className="meta-line">GSTIN: {supplier.gstin}</span>
              )}
            </div>

            {payablePaise > 0n && (
              <form
                className="sub-card auth-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  setError("");
                  payMutation.mutate();
                }}
              >
                <div className="row">
                  <strong>Pay Supplier</strong>
                  <button
                    type="button"
                    className="chip chip-sm"
                    onClick={() => setAmount(supplier.currentPayable)}
                  >
                    Full
                  </button>
                </div>
                <input
                  required
                  placeholder="Amount (₹)"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
                <div className="chip-group">
                  {PAY_METHODS.map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      className={`chip chip-sm ${method === k ? "chip-active" : ""}`}
                      onClick={() => setMethod(k)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <input
                  placeholder="Note (optional)"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
                {error && (
                  <p className="alert alert-error" role="alert">
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={payMutation.isPending}
                >
                  {payMutation.isPending ? "Saving…" : "Record Payment"}
                </button>
              </form>
            )}

            <div>
              <h3 className="pos-title mb-2">Ledger History</h3>
              {!detailQuery.data?.ledger.length ? (
                <p className="empty-box">No transactions yet.</p>
              ) : (
                <div className="timeline">
                  {detailQuery.data.ledger.map((e) => (
                    <div className="timeline-row" key={e.id}>
                      <div>
                        <strong>
                          {e.entryType === "CREDIT_PURCHASE"
                            ? `Credit Bill${e.purchaseNumber ? ` · ${e.purchaseNumber}` : ""}`
                            : `Paid · ${e.paymentMethod ?? ""}`}
                        </strong>
                        <div className="meta-line">
                          {formatIstDateTime(e.createdAt)} · {e.createdBy.name}
                          {e.note ? ` · ${e.note}` : ""}
                        </div>
                      </div>
                      <strong
                        className={
                          e.entryType === "PAYMENT_MADE" ? "text-ok" : "text-err"
                        }
                      >
                        {e.entryType === "PAYMENT_MADE" ? "-" : "+"}
                        {formatInrString(e.amount)}
                      </strong>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {payablePaise === 0n && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => deactivateMutation.mutate()}
              >
                Deactivate supplier
              </button>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}

function PurchaseDetailDrawer({
  businessId,
  purchaseId,
  onClose,
  onPaid,
}: {
  businessId: string;
  purchaseId: string;
  onClose: () => void;
  onPaid: (msg: string) => Promise<void>;
}) {
  const queryClient = useQueryClient();
  const detailQuery = useQuery({
    queryKey: ["purchase-detail", businessId, purchaseId],
    queryFn: () => getPurchase(businessId, purchaseId),
  });
  const [payOpen, setPayOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<ExpenseMethod>("UPI");
  const [requestId, setRequestId] = useState(() => makeReqId("ppay"));
  const [error, setError] = useState("");

  const p = detailQuery.data;
  const duePaise = p ? (parsePaise(p.amountDue) ?? 0n) : 0n;

  const payMutation = useMutation({
    mutationFn: () =>
      paySupplier(businessId, p!.supplier!.id, {
        clientRequestId: requestId,
        amount: amount.trim(),
        paymentMethod: method,
        purchaseId,
      }),
    onSuccess: async (res) => {
      setPayOpen(false);
      setError("");
      setRequestId(makeReqId("ppay"));
      await queryClient.invalidateQueries({
        queryKey: ["purchase-detail", businessId, purchaseId],
      });
      await onPaid(`Paid ${formatInrString(res.entry.amount)} toward ${p!.purchaseNumber}.`);
    },
    onError: (err) => setError(errorMessage(err)),
  });

  return (
    <div className="drawer-backdrop" role="presentation" onClick={onClose}>
      <aside
        className="side-drawer side-drawer-wide"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row mb-3">
          <div>
            <h2>{p?.purchaseNumber ?? "Purchase"}</h2>
            {p && <small>{formatIstDate(p.purchaseDate)}</small>}
          </div>
          <div className="row gap-2">
            {p && (
              <span className={STATUS_BADGE[p.paymentStatus].cls}>
                {STATUS_BADGE[p.paymentStatus].label}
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
          <p>Loading…</p>
        ) : !p ? (
          <p className="alert alert-error">Could not load purchase.</p>
        ) : (
          <div className="drawer-body">
            <div className="sub-card row">
              <div>
                <small>Supplier</small>
                <div>
                  <strong>{p.supplier?.name ?? "Unspecified"}</strong>
                </div>
              </div>
              {p.supplierInvoiceNo && (
                <div style={{ textAlign: "right" }}>
                  <small>Bill #</small>
                  <div>{p.supplierInvoiceNo}</div>
                </div>
              )}
            </div>

            <div className="overflow-auto">
              <table>
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Qty</th>
                    <th>Landed Cost</th>
                    <th>GST</th>
                    <th>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {p.items.map((i) => (
                    <tr key={i.id}>
                      <td>{i.productNameSnapshot}</td>
                      <td>{i.qty}</td>
                      <td>{formatInrString(i.landedUnitCost)}</td>
                      <td>{formatGstRate(i.gstRatePct)}</td>
                      <td>
                        <strong>{formatInrString(i.lineTotal)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="totals-box">
              <div className="row">
                <span>Taxable Value</span>
                <span>{formatInrString(p.subtotalExTax)}</span>
              </div>
              <div className="row">
                <span>Input GST</span>
                <span>{formatInrString(p.totalInputGst)}</span>
              </div>
              <div className="row">
                <span>Freight</span>
                <span>{formatInrString(p.freightAmount)}</span>
              </div>
              <div className="row grand-row">
                <span>Grand Total</span>
                <span>{formatInrString(p.grandTotal)}</span>
              </div>
              <div className="row meta-line">
                <span>Paid {formatInrString(p.amountPaid)}</span>
                <span>Due {formatInrString(p.amountDue)}</span>
              </div>
            </div>

            {duePaise > 0n && p.supplier && (
              <div className="stack" style={{ gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    setAmount(p.amountDue);
                    setPayOpen(!payOpen);
                  }}
                >
                  Pay Due
                </button>
                {payOpen && (
                  <form
                    className="sub-card auth-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      setError("");
                      payMutation.mutate();
                    }}
                  >
                    <input
                      required
                      inputMode="decimal"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                    />
                    <div className="chip-group">
                      {PAY_METHODS.map(([k, label]) => (
                        <button
                          key={k}
                          type="button"
                          className={`chip chip-sm ${method === k ? "chip-active" : ""}`}
                          onClick={() => setMethod(k)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {error && <p className="alert alert-error">{error}</p>}
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={payMutation.isPending}
                    >
                      Confirm Payment
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}

export default function Purchases({
  businessId,
  businessName,
  initialTab = "BILLS",
}: {
  businessId: string;
  businessName: string;
  initialTab?: Tab;
}) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [search, setSearch] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [hasPayable, setHasPayable] = useState(false);
  const [recordOpen, setRecordOpen] = useState(false);
  const [addSupplierOpen, setAddSupplierOpen] = useState(false);
  const [selectedPurchaseId, setSelectedPurchaseId] = useState<string | null>(
    null,
  );
  const [selectedSupplierId, setSelectedSupplierId] = useState<string | null>(
    null,
  );
  const [notice, setNotice] = useState("");

  // New supplier form state
  const [supName, setSupName] = useState("");
  const [supPhone, setSupPhone] = useState("");
  const [supGstin, setSupGstin] = useState("");
  const [supError, setSupError] = useState("");

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(search.trim()), 180);
    return () => clearTimeout(t);
  }, [search]);

  const purchasesQuery = useQuery({
    queryKey: ["purchases", businessId, debouncedQ],
    queryFn: () => listPurchases(businessId, { q: debouncedQ || undefined }),
    enabled: tab === "BILLS",
  });

  const suppliersQuery = useQuery({
    queryKey: ["suppliers", businessId, debouncedQ, hasPayable],
    queryFn: () =>
      listSuppliers(businessId, {
        q: debouncedQ || undefined,
        hasPayable,
      }),
    enabled: tab === "SUPPLIERS",
  });

  const refreshAll = async (msg: string) => {
    setNotice(msg);
    await queryClient.invalidateQueries({ queryKey: ["purchases", businessId] });
    await queryClient.invalidateQueries({ queryKey: ["suppliers", businessId] });
    await queryClient.invalidateQueries({ queryKey: ["products", businessId] });
    await queryClient.invalidateQueries({ queryKey: ["books", businessId] });
  };

  const addSupplierMutation = useMutation({
    mutationFn: () =>
      createSupplier(businessId, {
        name: supName.trim(),
        phone: supPhone.trim() || null,
        gstin: supGstin.trim() || null,
      }),
    onSuccess: async (s) => {
      setAddSupplierOpen(false);
      setSupName("");
      setSupPhone("");
      setSupGstin("");
      setSupError("");
      await refreshAll(`Added supplier ${s.name}.`);
    },
    onError: (err) => setSupError(errorMessage(err)),
  });

  return (
    <div className="stack">
      <div className="row flex-wrap">
        <div>
          <h2>Purchases &amp; Suppliers</h2>
          <small>{businessName} · Stock purchases &amp; payables</small>
        </div>
        {tab === "BILLS" ? (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setRecordOpen(true)}
          >
            <Plus size={16} aria-hidden /> Record Purchase
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setAddSupplierOpen(true)}
          >
            <Plus size={16} aria-hidden /> Add Supplier
          </button>
        )}
      </div>

      <div className="chip-group" role="tablist" aria-label="Purchases views">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "BILLS"}
          className={`chip ${tab === "BILLS" ? "chip-active" : ""}`}
          onClick={() => setTab("BILLS")}
        >
          Purchase Bills
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "SUPPLIERS"}
          className={`chip ${tab === "SUPPLIERS" ? "chip-active" : ""}`}
          onClick={() => setTab("SUPPLIERS")}
        >
          Suppliers
        </button>
      </div>

      {notice && (
        <p className="alert alert-ok" role="status">
          {notice}
        </p>
      )}

      {tab === "BILLS" && (
        <section>
          <p className="helper-note mb-3">
            Adding stock goes into Inventory (Asset). Cost moves to Expense
            (COGS) automatically when items sell.
          </p>
          <div className="inv-toolbar mb-3">
            <div className="search-bar">
              <Search size={15} aria-hidden />
              <input
                type="search"
                aria-label="Search purchases"
                placeholder="Bill #, supplier invoice, supplier…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>

          {purchasesQuery.isLoading ? (
            <p>Loading purchases…</p>
          ) : !purchasesQuery.data?.length ? (
            <p className="empty-box">No purchase bills recorded yet.</p>
          ) : (
            <div className="overflow-auto">
              <table aria-label="Purchase bills">
                <thead>
                  <tr>
                    <th>Purchase #</th>
                    <th>Date</th>
                    <th>Supplier</th>
                    <th>Total</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {purchasesQuery.data.map((p) => (
                    <tr
                      key={p.id}
                      className="clickable-row"
                      onClick={() => setSelectedPurchaseId(p.id)}
                    >
                      <td>
                        <strong>{p.purchaseNumber}</strong>
                        {p.supplierInvoiceNo && (
                          <div className="meta-line">{p.supplierInvoiceNo}</div>
                        )}
                      </td>
                      <td>{formatIstDate(p.purchaseDate)}</td>
                      <td>{p.supplier?.name ?? "Walk-in"}</td>
                      <td>
                        <strong>{formatInrString(p.grandTotal)}</strong>
                        {p.paymentStatus === "PARTIAL" && (
                          <div className="meta-line">
                            Due {formatInrString(p.amountDue)}
                          </div>
                        )}
                      </td>
                      <td>
                        <span className={STATUS_BADGE[p.paymentStatus].cls}>
                          {STATUS_BADGE[p.paymentStatus].label}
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

      {tab === "SUPPLIERS" && (
        <section>
          <div className="summary-strip mb-3">
            <span>
              Total Payable{" "}
              <strong className="text-err">
                {formatInrString(suppliersQuery.data?.summary.totalPayable ?? "0.00")}
              </strong>
            </span>
            <span>
              Creditors{" "}
              <strong>{suppliersQuery.data?.summary.creditorsCount ?? 0}</strong>
            </span>
          </div>

          <div className="inv-toolbar mb-3">
            <div className="search-bar">
              <Search size={15} aria-hidden />
              <input
                type="search"
                aria-label="Search suppliers"
                placeholder="Name, phone, GSTIN…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <button
              type="button"
              className={`chip ${hasPayable ? "chip-active" : ""}`}
              onClick={() => setHasPayable(!hasPayable)}
            >
              Owes Balance
            </button>
          </div>

          {suppliersQuery.isLoading ? (
            <p>Loading suppliers…</p>
          ) : !suppliersQuery.data?.suppliers.length ? (
            <p className="empty-box">No suppliers added yet.</p>
          ) : (
            <div className="overflow-auto">
              <table aria-label="Suppliers">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Phone</th>
                    <th>Payable</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {suppliersQuery.data.suppliers.map((s) => {
                    const due = (parsePaise(s.currentPayable) ?? 0n) > 0n;
                    return (
                      <tr
                        key={s.id}
                        className="clickable-row"
                        onClick={() => setSelectedSupplierId(s.id)}
                      >
                        <td>
                          <strong>{s.name}</strong>
                          {s.gstin && <div className="meta-line">{s.gstin}</div>}
                        </td>
                        <td>{s.phone ?? "—"}</td>
                        <td>
                          <strong className={due ? "text-err" : ""}>
                            {formatInrString(s.currentPayable)}
                          </strong>
                        </td>
                        <td>
                          {due ? (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedSupplierId(s.id);
                              }}
                            >
                              Pay
                            </button>
                          ) : (
                            <span className="meta-line">Settled</span>
                          )}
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

      {recordOpen && (
        <RecordPurchaseModal
          businessId={businessId}
          onClose={() => setRecordOpen(false)}
          onSaved={async (msg) => {
            setRecordOpen(false);
            await refreshAll(msg);
          }}
        />
      )}

      {addSupplierOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setAddSupplierOpen(false)}
        >
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="mb-3">Add Supplier</h2>
            <form
              className="auth-form"
              onSubmit={(e) => {
                e.preventDefault();
                setSupError("");
                addSupplierMutation.mutate();
              }}
            >
              <label className="field">
                <span>Name</span>
                <input
                  required
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                />
              </label>
              <label className="field">
                <span>Phone (optional)</span>
                <input
                  value={supPhone}
                  onChange={(e) => setSupPhone(e.target.value)}
                />
              </label>
              <label className="field">
                <span>GSTIN (optional)</span>
                <input
                  value={supGstin}
                  onChange={(e) => setSupGstin(e.target.value)}
                  maxLength={15}
                />
              </label>
              {supError && <p className="alert alert-error">{supError}</p>}
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setAddSupplierOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={addSupplierMutation.isPending}
                >
                  Save Supplier
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {selectedPurchaseId && (
        <PurchaseDetailDrawer
          businessId={businessId}
          purchaseId={selectedPurchaseId}
          onClose={() => setSelectedPurchaseId(null)}
          onPaid={refreshAll}
        />
      )}

      {selectedSupplierId && (
        <SupplierDrawer
          businessId={businessId}
          supplierId={selectedSupplierId}
          onClose={() => setSelectedSupplierId(null)}
          onChanged={refreshAll}
        />
      )}
    </div>
  );
}
