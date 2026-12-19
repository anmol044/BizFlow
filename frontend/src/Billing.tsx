import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Barcode,
  CheckCircle2,
  Plus,
  Printer,
  Receipt,
  Search,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import {
  createBill,
  createCustomer,
  errorMessage,
  getBill,
  listBills,
  listProducts,
  searchCustomers,
  type BillDetail,
  type CustomerSummary,
  type PaymentMethod,
  type StoreProduct,
} from "./api";
import {
  computeBillTotals,
  formatGstRate,
  formatInrString,
  formatPaise,
  formatQty,
  paiseToDecimalString,
  parsePaise,
  parseQtyMillis,
} from "./gst";

const METHOD_LABEL: Record<PaymentMethod, string> = {
  CASH: "Cash",
  UPI: "UPI",
  DEBIT_CARD: "Debit Card",
  CREDIT_CARD: "Credit Card",
  UDHAAR: "Udhaar",
};

const ALL_METHODS: PaymentMethod[] = [
  "CASH",
  "UPI",
  "DEBIT_CARD",
  "CREDIT_CARD",
  "UDHAAR",
];

interface CartLine {
  product: StoreProduct;
  qty: string;
}

interface PaymentDraftRow {
  key: string;
  method: PaymentMethod;
  amount: string;
  reference: string;
}

function makeRequestId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "req-" + Date.now() + "-" + Math.random().toString(36).slice(2, 12);
}

function formatPaymentSummary(
  payments: Array<{ method: PaymentMethod; amount: string }>,
) {
  const unique = Array.from(new Set(payments.map((p) => METHOD_LABEL[p.method])));
  return unique.join(" + ") || "—";
}

function CustomerPicker({
  businessId,
  selected,
  onSelect,
}: {
  businessId: string;
  selected: CustomerSummary | null;
  onSelect: (c: CustomerSummary | null) => void;
}) {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [err, setErr] = useState("");

  const customersQuery = useQuery({
    queryKey: ["customers", businessId, query.trim()],
    queryFn: () => searchCustomers(businessId, query),
    enabled: !selected && !adding,
  });

  const createMutation = useMutation({
    mutationFn: () =>
      createCustomer(businessId, {
        name: name.trim(),
        phone: phone.trim() || null,
      }),
    onSuccess: async (created) => {
      setErr("");
      setName("");
      setPhone("");
      setAdding(false);
      onSelect(created);
      await queryClient.invalidateQueries({ queryKey: ["customers", businessId] });
    },
    onError: (error) => setErr(errorMessage(error)),
  });

  if (selected) {
    return (
      <div className="selected-banner">
        <div>
          <strong>{selected.name}</strong>
          <div className="meta-line">
            {selected.phone ? `${selected.phone} · ` : ""}
            Due {formatInrString(selected.currentBalance)}
          </div>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => onSelect(null)}
        >
          Change
        </button>
      </div>
    );
  }

  if (adding) {
    return (
      <div className="sub-card">
        <div className="row mb-2">
          <strong className="text-xs">New customer</strong>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setAdding(false);
              setErr("");
            }}
          >
            Cancel
          </button>
        </div>
        <div className="inv-form">
          <label className="field">
            <span>Name</span>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ramesh Verma"
            />
          </label>
          <label className="field">
            <span>Phone (optional)</span>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="9876543210"
            />
          </label>
          {err && (
            <p className="alert alert-error field-full" role="alert">
              {err}
            </p>
          )}
          <div className="field-full">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!name.trim() || createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              {createMutation.isPending ? "Saving…" : "Save & select"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="sub-card">
      <div className="row gap-2 mb-2">
        <div className="search-bar">
          <Search size={14} aria-hidden />
          <input
            type="search"
            aria-label="Search customer"
            placeholder="Search name or phone…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => setAdding(true)}
        >
          <UserPlus size={14} aria-hidden /> Quick Add
        </button>
      </div>
      {customersQuery.isLoading ? (
        <small>Loading customers…</small>
      ) : !customersQuery.data?.customers.length ? (
        <small>No matching customers yet.</small>
      ) : (
        <div className="customer-list">
          {customersQuery.data.customers.slice(0, 6).map((c) => (
            <button
              key={c.id}
              type="button"
              className="customer-option"
              onClick={() => onSelect(c)}
            >
              <span>
                <strong>{c.name}</strong>
                {c.phone ? ` · ${c.phone}` : ""}
              </span>
              <small>Due {formatInrString(c.currentBalance)}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ReceiptModal({
  bill,
  onClose,
  onNewBill,
}: {
  bill: BillDetail;
  onClose: () => void;
  onNewBill?: () => void;
}) {
  const gstPaise = parsePaise(bill.totalGst) ?? 0n;
  const cgstPaise = gstPaise / 2n;
  const sgstPaise = gstPaise - cgstPaise;
  const hasUdhaar = bill.payments.some((p) => p.method === "UDHAAR");

  return (
    <div className="modal-backdrop receipt-backdrop" role="presentation" onClick={onClose}>
      <section
        className="modal-card receipt-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="receipt-heading"
        onClick={(e) => e.stopPropagation()}
      >
        <div id="printable-receipt" className="receipt-sheet">
          <div className="receipt-head">
            <h2 id="receipt-heading">{bill.business.name}</h2>
            {bill.business.address && <p>{bill.business.address}</p>}
            {bill.business.phone && <p>Ph: {bill.business.phone}</p>}
            {bill.business.gstin && <p>GSTIN: {bill.business.gstin}</p>}
          </div>
          <div className="receipt-meta">
            <div className="row">
              <span>Bill: <strong>{bill.billNumber}</strong></span>
              <span>{new Date(bill.createdAt).toLocaleString("en-IN")}</span>
            </div>
            <div className="row">
              <span>Cashier: {bill.createdBy.name}</span>
              {bill.customer && <span>Customer: {bill.customer.name}</span>}
            </div>
            {bill.customer?.phone && <div>Phone: {bill.customer.phone}</div>}
          </div>

          <table className="receipt-table" aria-label="Receipt items">
            <thead>
              <tr>
                <th>Item</th>
                <th>Qty</th>
                <th>Rate</th>
                <th className="num">Amt</th>
              </tr>
            </thead>
            <tbody>
              {bill.items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <div>
                      {item.brandSnapshot ? `${item.brandSnapshot} ` : ""}
                      {item.productNameSnapshot}
                    </div>
                    <small>
                      {item.packLabelSnapshot ?? item.baseUnitSnapshot} · GST{" "}
                      {item.gstRatePctSnapshot}%{" "}
                      {item.priceIsTaxInclusiveSnapshot ? "Incl." : "+GST"}
                    </small>
                  </td>
                  <td>{formatQty(item.qty, item.baseUnitSnapshot)}</td>
                  <td>{formatInrString(item.unitPriceSnapshot)}</td>
                  <td className="num">{formatInrString(item.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="receipt-totals">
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
              <span>Taxable Value</span>
              <span>{formatInrString(bill.taxableValue)}</span>
            </div>
            <div className="row">
              <span>CGST</span>
              <span>{formatPaise(cgstPaise)}</span>
            </div>
            <div className="row">
              <span>SGST</span>
              <span>{formatPaise(sgstPaise)}</span>
            </div>
            <div className="row receipt-grand">
              <span>Grand Total</span>
              <span>{formatInrString(bill.grandTotal)}</span>
            </div>
          </div>

          <div className="receipt-payments">
            <strong>Payments</strong>
            {bill.payments.map((p) => (
              <div className="row" key={p.id}>
                <span>
                  {METHOD_LABEL[p.method]}
                  {p.reference ? ` (${p.reference})` : ""}
                </span>
                <span>{formatInrString(p.amount)}</span>
              </div>
            ))}
            {bill.cashTendered && (
              <div className="row">
                <span>Cash received</span>
                <span>{formatInrString(bill.cashTendered)}</span>
              </div>
            )}
            {bill.changeReturned && (parsePaise(bill.changeReturned) ?? 0n) > 0n && (
              <div className="row">
                <span>Change returned</span>
                <span>{formatInrString(bill.changeReturned)}</span>
              </div>
            )}
          </div>

          {hasUdhaar && bill.customer && (
            <div className="receipt-udhaar">
              Updated Udhaar balance: {formatInrString(bill.customer.currentBalance)}
            </div>
          )}

          <p className="receipt-foot">Thank you for shopping with us!</p>
        </div>

        <div className="modal-actions no-print mt-4">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => window.print()}
          >
            <Printer size={15} aria-hidden /> Print Receipt
          </button>
          {onNewBill && (
            <button type="button" className="btn btn-primary" onClick={onNewBill}>
              New Bill
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

function PaymentModal({
  businessId,
  grandTotalPaise,
  customer,
  onSelectCustomer,
  onSubmit,
  busy,
  error,
  onClose,
}: {
  businessId: string;
  grandTotalPaise: bigint;
  customer: CustomerSummary | null;
  onSelectCustomer: (c: CustomerSummary | null) => void;
  onSubmit: (payload: {
    payments: Array<{
      method: PaymentMethod;
      amount: string;
      reference: string | null;
    }>;
    cashTendered: string | null;
  }) => void;
  busy: boolean;
  error: string;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<PaymentDraftRow[]>([
    {
      key: makeRequestId(),
      method: "CASH",
      amount: paiseToDecimalString(grandTotalPaise),
      reference: "",
    },
  ]);
  const [cashReceived, setCashReceived] = useState("");
  const [localError, setLocalError] = useState("");

  const allocatedPaise = useMemo(
    () =>
      rows.reduce((acc, r) => {
        const p = parsePaise(r.amount);
        return p !== null ? acc + p : acc;
      }, 0n),
    [rows],
  );
  const remainingPaise = grandTotalPaise - allocatedPaise;
  const cashTotalPaise = useMemo(
    () =>
      rows
        .filter((r) => r.method === "CASH")
        .reduce((acc, r) => {
          const p = parsePaise(r.amount);
          return p !== null ? acc + p : acc;
        }, 0n),
    [rows],
  );
  const hasUdhaar = rows.some((r) => {
    if (r.method !== "UDHAAR") return false;
    const p = parsePaise(r.amount);
    return p !== null && p > 0n;
  });
  const cashReceivedPaise = cashReceived.trim()
    ? parsePaise(cashReceived)
    : null;
  const changePaise =
    cashReceivedPaise !== null && cashTotalPaise > 0n
      ? cashReceivedPaise - cashTotalPaise
      : null;

  const progressPct =
    grandTotalPaise > 0n
      ? Math.min(100, Number((allocatedPaise * 100n) / grandTotalPaise))
      : 100;

  function setFullMethod(method: PaymentMethod) {
    setRows([
      {
        key: makeRequestId(),
        method,
        amount: paiseToDecimalString(grandTotalPaise),
        reference: "",
      },
    ]);
    setLocalError("");
  }

  function addSplitRow() {
    const used = new Set(rows.map((r) => r.method));
    const nextMethod = ALL_METHODS.find((m) => !used.has(m)) ?? "UPI";
    setRows([
      ...rows,
      {
        key: makeRequestId(),
        method: nextMethod,
        amount: remainingPaise > 0n ? paiseToDecimalString(remainingPaise) : "",
        reference: "",
      },
    ]);
  }

  function handleConfirm(e: FormEvent) {
    e.preventDefault();
    setLocalError("");
    if (grandTotalPaise > 0n && remainingPaise !== 0n) {
      return setLocalError("Payment total must match the bill total.");
    }
    if (hasUdhaar && !customer) {
      return setLocalError("Select a customer for the Udhaar amount.");
    }
    if (
      cashTotalPaise > 0n &&
      cashReceivedPaise !== null &&
      cashReceivedPaise < cashTotalPaise
    ) {
      return setLocalError("Cash received cannot be less than the Cash amount.");
    }
    const cleanPayments =
      grandTotalPaise === 0n
        ? []
        : rows.map((r) => ({
            method: r.method,
            amount: paiseToDecimalString(parsePaise(r.amount) ?? 0n),
            reference: r.reference.trim() || null,
          }));
    if (cleanPayments.some((p) => (parsePaise(p.amount) ?? 0n) <= 0n)) {
      return setLocalError("Every payment row must be greater than ₹0.00.");
    }
    onSubmit({
      payments: cleanPayments,
      cashTendered:
        cashTotalPaise > 0n && cashReceivedPaise !== null
          ? paiseToDecimalString(cashReceivedPaise)
          : null,
    });
  }

  const canSubmit =
    !busy &&
    (grandTotalPaise === 0n || remainingPaise === 0n) &&
    (!hasUdhaar || Boolean(customer)) &&
    (cashReceivedPaise === null ||
      cashTotalPaise === 0n ||
      cashReceivedPaise >= cashTotalPaise);

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="payment-heading"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row mb-3">
          <div>
            <h2 id="payment-heading">Payment</h2>
            <small>
              Total Payable: <strong>{formatPaise(grandTotalPaise)}</strong>
            </small>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="auth-form">
          <div className="chip-group" role="group" aria-label="Quick full pay">
            {ALL_METHODS.map((method) => (
              <button
                key={method}
                type="button"
                className={`chip ${rows.length === 1 && rows[0].method === method ? "chip-active" : ""}`}
                onClick={() => setFullMethod(method)}
              >
                {METHOD_LABEL[method]}
              </button>
            ))}
          </div>

          <div className="payment-rows">
            {rows.map((row) => {
              const otherPaise = rows
                .filter((r) => r.key !== row.key)
                .reduce((acc, r) => acc + (parsePaise(r.amount) ?? 0n), 0n);
              const fillPaise = grandTotalPaise - otherPaise;
              const showRef =
                row.method === "UPI" ||
                row.method === "DEBIT_CARD" ||
                row.method === "CREDIT_CARD";
              return (
                <div key={row.key} className="payment-row">
                  <select
                    aria-label="Payment method"
                    value={row.method}
                    onChange={(e) =>
                      setRows(
                        rows.map((r) =>
                          r.key === row.key
                            ? { ...r, method: e.target.value as PaymentMethod }
                            : r,
                        ),
                      )
                    }
                  >
                    {ALL_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {METHOD_LABEL[m]}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    inputMode="decimal"
                    aria-label={`${METHOD_LABEL[row.method]} amount`}
                    value={row.amount}
                    onChange={(e) =>
                      setRows(
                        rows.map((r) =>
                          r.key === row.key ? { ...r, amount: e.target.value } : r,
                        ),
                      )
                    }
                    placeholder="0.00"
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      setRows(
                        rows.map((r) =>
                          r.key === row.key
                            ? {
                                ...r,
                                amount:
                                  fillPaise > 0n
                                    ? paiseToDecimalString(fillPaise)
                                    : "0.00",
                              }
                            : r,
                        ),
                      )
                    }
                  >
                    Fill remaining
                  </button>
                  {rows.length > 1 && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      aria-label="Remove payment row"
                      onClick={() =>
                        setRows(rows.filter((r) => r.key !== row.key))
                      }
                    >
                      <X size={14} />
                    </button>
                  )}
                  {showRef && (
                    <input
                      className="payment-ref"
                      type="text"
                      placeholder="Ref / UTR / Last 4 (optional)"
                      value={row.reference}
                      onChange={(e) =>
                        setRows(
                          rows.map((r) =>
                            r.key === row.key
                              ? { ...r, reference: e.target.value }
                              : r,
                          ),
                        )
                      }
                    />
                  )}
                </div>
              );
            })}
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={addSplitRow}
          >
            <Plus size={14} aria-hidden /> Split payment
          </button>

          <div className="alloc-box">
            <div className="alloc-bar">
              <div
                className={`alloc-fill ${remainingPaise === 0n ? "alloc-ok" : remainingPaise < 0n ? "alloc-over" : ""}`}
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="row meta-line">
              <span>Allocated {formatPaise(allocatedPaise)}</span>
              <span
                className={
                  remainingPaise === 0n
                    ? "text-ok"
                    : "text-err"
                }
              >
                {remainingPaise === 0n ? (
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 size={13} aria-hidden /> Balanced ₹0.00
                  </span>
                ) : remainingPaise > 0n ? (
                  `Remaining ${formatPaise(remainingPaise)}`
                ) : (
                  `Over by ${formatPaise(-remainingPaise)}`
                )}
              </span>
            </div>
          </div>

          {cashTotalPaise > 0n && (
            <div className="sub-card">
              <label className="field">
                <span>Cash received from customer (optional)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={cashReceived}
                  onChange={(e) => setCashReceived(e.target.value)}
                  placeholder={paiseToDecimalString(cashTotalPaise)}
                />
              </label>
              {changePaise !== null && (
                <p className={`mt-2 text-xs ${changePaise >= 0n ? "text-ok" : "text-err"}`}>
                  {changePaise >= 0n
                    ? `Change to return: ${formatPaise(changePaise)}`
                    : `Short by ${formatPaise(-changePaise)}`}
                </p>
              )}
            </div>
          )}

          {hasUdhaar && (
            <div className="field">
              <span>Customer required for Udhaar</span>
              <CustomerPicker
                businessId={businessId}
                selected={customer}
                onSelect={onSelectCustomer}
              />
            </div>
          )}

          {(localError || error) && (
            <p className="alert alert-error" role="alert">
              {localError || error}
            </p>
          )}

          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!canSubmit}
            >
              {busy ? "Completing…" : "Complete Bill"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

export default function Billing({
  businessId,
  businessName,
}: {
  businessId: string;
  businessName: string;
}) {
  const queryClient = useQueryClient();
  const searchRef = useRef<HTMLInputElement>(null);
  const [view, setView] = useState<"COUNTER" | "RECENT">("COUNTER");
  const [searchText, setSearchText] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [billSearch, setBillSearch] = useState("");

  const [cart, setCart] = useState<CartLine[]>([]);
  const [discount, setDiscount] = useState("");
  const [note, setNote] = useState("");
  const [customer, setCustomer] = useState<CustomerSummary | null>(null);
  const [showExtras, setShowExtras] = useState(false);

  const [clientRequestId, setClientRequestId] = useState(makeRequestId);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [billError, setBillError] = useState("");
  const [receipt, setReceipt] = useState<BillDetail | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(searchText.trim()), 180);
    return () => clearTimeout(t);
  }, [searchText]);

  const productsQuery = useQuery({
    queryKey: ["billing-products", businessId, debouncedQ],
    queryFn: () => listProducts(businessId, { q: debouncedQ || undefined }),
    enabled: view === "COUNTER",
  });

  const billsQuery = useQuery({
    queryKey: ["bills", businessId, billSearch.trim()],
    queryFn: () => listBills(businessId, { q: billSearch.trim(), limit: 30 }),
    enabled: view === "RECENT",
  });

  const totals = useMemo(
    () =>
      computeBillTotals(
        cart.map((line) => ({
          unitPrice: line.product.sellingPrice,
          qty: line.qty,
          gstRatePct: line.product.gstRatePct,
          priceIsTaxInclusive: line.product.priceIsTaxInclusive,
        })),
        discount,
      ),
    [cart, discount],
  );

  const stockIssues = useMemo(() => {
    const map = new Map<string, string>();
    for (const line of cart) {
      const want = parseQtyMillis(line.qty);
      const avail = parseQtyMillis(line.product.currentQty) ?? 0n;
      if (want === null || want <= 0n) {
        map.set(line.product.id, "Enter a valid quantity");
      } else if (want > avail) {
        map.set(
          line.product.id,
          `Only ${formatQty(line.product.currentQty, line.product.baseUnit)} left`,
        );
      }
    }
    return map;
  }, [cart]);

  function addProductToCart(product: StoreProduct) {
    const avail = parseQtyMillis(product.currentQty) ?? 0n;
    if (avail <= 0n) return;
    setNotice("");
    setCart((prev) => {
      const existing = prev.find((l) => l.product.id === product.id);
      if (!existing) {
        const defaultQty = product.baseUnit === "pcs" ? "1" : "1";
        return [...prev, { product, qty: defaultQty }];
      }
      const current = parseQtyMillis(existing.qty) ?? 0n;
      const step = product.baseUnit === "pcs" ? 1000n : 500n;
      const next = current + step;
      if (next > avail) return prev;
      const whole = next / 1000n;
      const frac = String(next % 1000n).padStart(3, "0").replace(/0+$/, "");
      const formatted = frac ? `${whole}.${frac}` : String(whole);
      return prev.map((l) =>
        l.product.id === product.id ? { ...l, qty: formatted } : l,
      );
    });
  }

  function updateQty(productId: string, nextQty: string) {
    setCart((prev) =>
      prev.map((l) => (l.product.id === productId ? { ...l, qty: nextQty } : l)),
    );
  }

  function stepQty(line: CartLine, deltaMillis: bigint) {
    const current = parseQtyMillis(line.qty) ?? 0n;
    const avail = parseQtyMillis(line.product.currentQty) ?? 0n;
    const next = current + deltaMillis;
    if (next <= 0n) return;
    const clamped = next > avail ? avail : next;
    const whole = clamped / 1000n;
    const frac = String(clamped % 1000n).padStart(3, "0").replace(/0+$/, "");
    updateQty(line.product.id, frac ? `${whole}.${frac}` : String(whole));
  }

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    const raw = searchText.trim();
    if (!raw || !productsQuery.data) return;
    const exact = productsQuery.data.find(
      (p) => p.barcode && p.barcode === raw,
    );
    if (exact) {
      addProductToCart(exact);
      setSearchText("");
    }
  }

  const createBillMutation = useMutation({
    mutationFn: (payload: {
      payments: Array<{
        method: PaymentMethod;
        amount: string;
        reference: string | null;
      }>;
      cashTendered: string | null;
    }) =>
      createBill(businessId, {
        clientRequestId,
        items: cart.map((line) => ({
          storeProductId: line.product.id,
          qty: line.qty.trim(),
        })),
        discountAmount: discount.trim() || "0",
        customerId: customer?.id ?? null,
        payments: payload.payments,
        cashTendered: payload.cashTendered,
        note: note.trim() || null,
      }),
    onSuccess: async (completed) => {
      setBillError("");
      setPaymentOpen(false);
      setReceipt(completed);
      await queryClient.invalidateQueries({ queryKey: ["billing-products", businessId] });
      await queryClient.invalidateQueries({ queryKey: ["products", businessId] });
      await queryClient.invalidateQueries({ queryKey: ["bills", businessId] });
      await queryClient.invalidateQueries({ queryKey: ["customers", businessId] });
    },
    onError: (err) => setBillError(errorMessage(err)),
  });

  function resetDraft() {
    setCart([]);
    setDiscount("");
    setNote("");
    setCustomer(null);
    setShowExtras(false);
    setBillError("");
    setReceipt(null);
    setClientRequestId(makeRequestId());
    setTimeout(() => searchRef.current?.focus(), 50);
  }

  const canProceed =
    cart.length > 0 &&
    stockIssues.size === 0 &&
    !totals.discountInvalid &&
    !totals.lines.some((l) => l.invalid);

  return (
    <div className="stack">
      <div className="row flex-wrap">
        <div>
          <h2>Billing</h2>
          <small>{businessName}</small>
        </div>
        <div className="chip-group" role="tablist" aria-label="Billing view">
          <button
            type="button"
            role="tab"
            aria-selected={view === "COUNTER"}
            className={`chip ${view === "COUNTER" ? "chip-active" : ""}`}
            onClick={() => setView("COUNTER")}
          >
            Counter
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "RECENT"}
            className={`chip ${view === "RECENT" ? "chip-active" : ""}`}
            onClick={() => setView("RECENT")}
          >
            <Receipt size={14} aria-hidden /> Recent Bills
          </button>
        </div>
      </div>

      {notice && (
        <p className="alert alert-ok" role="status">
          {notice}
        </p>
      )}

      {view === "COUNTER" ? (
        <div className="pos-grid">
          <section className="pos-panel" aria-labelledby="pos-products-heading">
            <div className="row mb-3">
              <h3 id="pos-products-heading" className="pos-title">
                Products
              </h3>
              <small>Click to add</small>
            </div>
            <form className="search-bar mb-3" onSubmit={handleSearchSubmit}>
              <Barcode size={16} aria-hidden />
              <input
                ref={searchRef}
                type="search"
                aria-label="Search store products or scan barcode"
                placeholder="Search item or scan barcode + Enter…"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
              />
            </form>

            {productsQuery.isLoading ? (
              <p>Loading products…</p>
            ) : productsQuery.isError ? (
              <p className="alert alert-error">Could not load store products.</p>
            ) : !productsQuery.data?.length ? (
              <p className="empty-box">No active products found.</p>
            ) : (
              <div className="pos-product-list">
                {productsQuery.data.map((product) => {
                  const avail = parseQtyMillis(product.currentQty) ?? 0n;
                  const out = avail <= 0n;
                  return (
                    <button
                      key={product.id}
                      type="button"
                      disabled={out}
                      className={`pos-product-row ${out ? "pos-disabled" : ""}`}
                      onClick={() => addProductToCart(product)}
                    >
                      <div className="pos-product-info">
                        <strong>
                          {product.brand ? `${product.brand} ` : ""}
                          {product.name}
                        </strong>
                        <span className="meta-line">
                          {product.packLabel ?? product.baseUnit} ·{" "}
                          {out
                            ? "Out of stock"
                            : `${formatQty(product.currentQty, product.baseUnit)} left`}
                        </span>
                      </div>
                      <div className="pos-product-price">
                        <strong>{formatInrString(product.sellingPrice)}</strong>
                        <span
                          className={`tax-badge ${product.priceIsTaxInclusive ? "tax-incl" : "tax-excl"}`}
                        >
                          {product.priceIsTaxInclusive ? "Incl. GST" : "+GST"}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section className="pos-panel" aria-labelledby="pos-cart-heading">
            <div className="row mb-3">
              <h3 id="pos-cart-heading" className="pos-title">
                Current Bill
              </h3>
              {cart.length > 0 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={resetDraft}
                >
                  Clear
                </button>
              )}
            </div>

            {!cart.length ? (
              <div className="empty-box">
                <p>Cart is empty. Tap a product or scan a barcode to start.</p>
              </div>
            ) : (
              <>
                <div className="cart-list">
                  {cart.map((line, idx) => {
                    const isLoose = line.product.baseUnit !== "pcs";
                    const issue = stockIssues.get(line.product.id);
                    const calc = totals.lines[idx];
                    return (
                      <div key={line.product.id} className="cart-row">
                        <div className="row">
                          <div>
                            <strong>
                              {line.product.brand ? `${line.product.brand} ` : ""}
                              {line.product.name}
                            </strong>
                            <div className="meta-line">
                              {line.product.packLabel ?? line.product.baseUnit} ·{" "}
                              {formatInrString(line.product.sellingPrice)} · GST{" "}
                              {formatGstRate(line.product.gstRatePct)}{" "}
                              {line.product.priceIsTaxInclusive ? "Incl." : "+GST"}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label={`Remove ${line.product.name}`}
                            onClick={() =>
                              setCart(
                                cart.filter(
                                  (c) => c.product.id !== line.product.id,
                                ),
                              )
                            }
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>

                        <div className="cart-controls">
                          <div className="qty-box">
                            {!isLoose && (
                              <button
                                type="button"
                                className="qty-btn"
                                aria-label={`Decrease ${line.product.name}`}
                                onClick={() => stepQty(line, -1000n)}
                              >
                                −
                              </button>
                            )}
                            <input
                              type="text"
                              inputMode="decimal"
                              aria-label={`Quantity for ${line.product.name}`}
                              value={line.qty}
                              onChange={(e) =>
                                updateQty(line.product.id, e.target.value)
                              }
                            />
                            {!isLoose && (
                              <button
                                type="button"
                                className="qty-btn"
                                aria-label={`Increase ${line.product.name}`}
                                onClick={() => stepQty(line, 1000n)}
                              >
                                +
                              </button>
                            )}
                          </div>
                          <strong className="cart-line-total">
                            {calc && !calc.invalid ? formatPaise(calc.totalPaise) : "—"}
                          </strong>
                        </div>

                        {isLoose && (
                          <div className="chip-group mt-1">
                            {(line.product.baseUnit === "kg"
                              ? [
                                  ["0.1", "100g"],
                                  ["0.25", "250g"],
                                  ["0.5", "500g"],
                                  ["1", "1kg"],
                                ]
                              : [
                                  ["0.1", "100ml"],
                                  ["0.25", "250ml"],
                                  ["0.5", "500ml"],
                                  ["1", "1L"],
                                ]
                            ).map(([val, label]) => (
                              <button
                                key={val}
                                type="button"
                                className={`chip chip-sm ${line.qty === val ? "chip-active" : ""}`}
                                onClick={() => updateQty(line.product.id, val)}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        )}

                        {issue && (
                          <p className="cart-warning" role="alert">
                            {issue}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="mt-3">
                  <button
                    type="button"
                    className="link-toggle"
                    onClick={() => setShowExtras(!showExtras)}
                  >
                    {showExtras
                      ? "Hide customer, discount & note"
                      : "+ Customer, discount or note"}
                  </button>
                  {showExtras && (
                    <div className="extras-box mt-2">
                      <div className="field">
                        <span>Customer (optional)</span>
                        <CustomerPicker
                          businessId={businessId}
                          selected={customer}
                          onSelect={setCustomer}
                        />
                      </div>
                      <label className="field">
                        <span>Flat discount (₹)</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={discount}
                          onChange={(e) => setDiscount(e.target.value)}
                          placeholder="0.00"
                        />
                      </label>
                      <label className="field">
                        <span>Note (optional)</span>
                        <input
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                          placeholder="Optional bill note"
                        />
                      </label>
                    </div>
                  )}
                </div>

                <div className="totals-box mt-3">
                  <div className="row">
                    <span>Subtotal</span>
                    <span>{formatPaise(totals.subtotalPaise)}</span>
                  </div>
                  {totals.discountPaise > 0n && (
                    <div className="row">
                      <span>Discount</span>
                      <span>-{formatPaise(totals.discountPaise)}</span>
                    </div>
                  )}
                  <div className="row">
                    <span>Taxable Value</span>
                    <span>{formatPaise(totals.taxablePaise)}</span>
                  </div>
                  <div className="row">
                    <span>GST (CGST {formatPaise(totals.cgstPaise)} + SGST {formatPaise(totals.sgstPaise)})</span>
                    <span>{formatPaise(totals.gstPaise)}</span>
                  </div>
                  <div className="row grand-row">
                    <span>Grand Total</span>
                    <span>{formatPaise(totals.grandTotalPaise)}</span>
                  </div>
                </div>

                {totals.discountInvalid && (
                  <p className="alert alert-error mt-2" role="alert">
                    Discount must be between ₹0.00 and the subtotal.
                  </p>
                )}

                <button
                  type="button"
                  className="btn btn-primary w-full mt-3"
                  disabled={!canProceed}
                  onClick={() => {
                    setBillError("");
                    setPaymentOpen(true);
                  }}
                >
                  Proceed to Payment
                </button>
              </>
            )}
          </section>
        </div>
      ) : (
        <section aria-labelledby="recent-bills-heading">
          <div className="row flex-wrap mb-3">
            <h3 id="recent-bills-heading" className="pos-title">
              Recent Bills
            </h3>
            <div className="search-bar" style={{ maxWidth: 320 }}>
              <Search size={15} aria-hidden />
              <input
                type="search"
                aria-label="Search recent bills"
                placeholder="Bill # or customer name…"
                value={billSearch}
                onChange={(e) => setBillSearch(e.target.value)}
              />
            </div>
          </div>
          {billsQuery.isLoading ? (
            <p>Loading bills…</p>
          ) : billsQuery.isError ? (
            <p className="alert alert-error">Could not load recent bills.</p>
          ) : !billsQuery.data?.bills.length ? (
            <p className="empty-box">No bills yet.</p>
          ) : (
            <div className="overflow-auto" tabIndex={0}>
              <table aria-label="Recent bills">
                <thead>
                  <tr>
                    <th>Bill #</th>
                    <th>Date</th>
                    <th>Customer</th>
                    <th>Payment</th>
                    <th>Cashier</th>
                    <th>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {billsQuery.data.bills.map((b) => (
                    <tr
                      key={b.id}
                      className="clickable-row"
                      onClick={async () => {
                        const detail = await getBill(businessId, b.id);
                        setReceipt(detail);
                      }}
                    >
                      <td>
                        <strong>{b.billNumber}</strong>
                      </td>
                      <td>{new Date(b.createdAt).toLocaleString("en-IN")}</td>
                      <td>{b.customer?.name ?? "Walk-in"}</td>
                      <td>
                        <span className="role-badge role-EMPLOYEE">
                          {formatPaymentSummary(b.payments)}
                        </span>
                      </td>
                      <td>{b.createdBy.name}</td>
                      <td>
                        <strong>{formatInrString(b.grandTotal)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {paymentOpen && (
        <PaymentModal
          businessId={businessId}
          grandTotalPaise={totals.grandTotalPaise}
          customer={customer}
          onSelectCustomer={setCustomer}
          busy={createBillMutation.isPending}
          error={billError}
          onClose={() => setPaymentOpen(false)}
          onSubmit={(payload) => createBillMutation.mutate(payload)}
        />
      )}

      {receipt && (
        <ReceiptModal
          bill={receipt}
          onClose={() => {
            setReceipt(null);
            if (view === "COUNTER" && cart.length > 0) resetDraft();
          }}
          onNewBill={view === "COUNTER" ? resetDraft : undefined}
        />
      )}
    </div>
  );
}
