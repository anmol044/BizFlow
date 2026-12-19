import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageCircle, Plus, Search, X } from "lucide-react";
import {
  collectCustomerPayment,
  createCustomer,
  errorMessage,
  getCustomer,
  searchCustomers,
  updateCustomer,
  type ExpenseMethod,
  type Role,
} from "./api";
import { formatInrString, parsePaise } from "./gst";

const PAY_METHODS: Array<[ExpenseMethod, string]> = [
  ["CASH", "Cash"],
  ["UPI", "UPI"],
  ["DEBIT_CARD", "Debit"],
  ["CREDIT_CARD", "Credit"],
];

function makeRequestId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "pay-" + Date.now() + "-" + Math.random().toString(36).slice(2, 12);
}

function normalizeIndianMobile(phone: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  const last10 =
    digits.length === 12 && digits.startsWith("91")
      ? digits.slice(2)
      : digits.length === 11 && digits.startsWith("0")
        ? digits.slice(1)
        : digits;
  return /^[6-9]\d{9}$/.test(last10) ? last10 : null;
}

function CustomerDrawer({
  businessId,
  businessName,
  customerId,
  canManage,
  onClose,
  onChanged,
}: {
  businessId: string;
  businessName: string;
  customerId: string;
  canManage: boolean;
  onClose: () => void;
  onChanged: (msg?: string) => Promise<void>;
}) {
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<ExpenseMethod>("CASH");
  const [note, setNote] = useState("");
  const [requestId, setRequestId] = useState(makeRequestId);
  const [payError, setPayError] = useState("");
  const [paySuccess, setPaySuccess] = useState("");

  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [manageError, setManageError] = useState("");

  const detailQuery = useQuery({
    queryKey: ["customer-detail", businessId, customerId],
    queryFn: () => getCustomer(businessId, customerId),
  });

  const customer = detailQuery.data?.customer;
  const balancePaise = customer ? (parsePaise(customer.currentBalance) ?? 0n) : 0n;
  const mobile10 = customer ? normalizeIndianMobile(customer.phone) : null;

  const payMutation = useMutation({
    mutationFn: () =>
      collectCustomerPayment(businessId, customerId, {
        clientRequestId: requestId,
        amount: amount.trim(),
        paymentMethod: method,
        note: note.trim() || null,
      }),
    onSuccess: async (res) => {
      setPayError("");
      setPaySuccess(
        `Recorded ${formatInrString(res.entry.amount)}. Balance: ${formatInrString(res.customer.currentBalance)}.`,
      );
      setAmount("");
      setNote("");
      setRequestId(makeRequestId());
      await queryClient.invalidateQueries({
        queryKey: ["customer-detail", businessId, customerId],
      });
      await onChanged();
    },
    onError: (err) => {
      setPaySuccess("");
      setPayError(errorMessage(err));
    },
  });

  const editMutation = useMutation({
    mutationFn: (input: { name?: string; phone?: string | null; isActive?: boolean }) =>
      updateCustomer(businessId, customerId, input),
    onSuccess: async (_res, vars) => {
      setManageError("");
      if (vars.isActive === false) {
        await onChanged("Customer deactivated.");
        onClose();
        return;
      }
      setEditing(false);
      await queryClient.invalidateQueries({
        queryKey: ["customer-detail", businessId, customerId],
      });
      await onChanged("Customer details updated.");
    },
    onError: (err) => setManageError(errorMessage(err)),
  });

  const reminderHref =
    customer && balancePaise > 0n && mobile10
      ? `https://wa.me/91${mobile10}?text=${encodeURIComponent(
          `Hello ${customer.name}, a gentle reminder that your pending balance at ${businessName} is ${formatInrString(customer.currentBalance)}. Thank you!`,
        )}`
      : null;

  return (
    <div className="drawer-backdrop" role="presentation" onClick={onClose}>
      <aside
        className="side-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-customer-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row mb-3">
          <div>
            <h2 id="drawer-customer-title">{customer?.name ?? "Customer"}</h2>
            {customer?.phone && <small>{customer.phone}</small>}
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
          <p>Loading ledger…</p>
        ) : detailQuery.isError || !customer ? (
          <p className="alert alert-error">Could not load customer details.</p>
        ) : (
          <div className="drawer-body">
            <div className="balance-card">
              <small>Pending Udhaar</small>
              <strong>{formatInrString(customer.currentBalance)}</strong>
              {reminderHref && (
                <a
                  className="btn btn-secondary btn-sm mt-2"
                  href={reminderHref}
                  target="_blank"
                  rel="noreferrer"
                >
                  <MessageCircle size={14} aria-hidden /> WhatsApp Reminder
                </a>
              )}
            </div>

            {balancePaise > 0n && (
              <form
                className="sub-card auth-form"
                onSubmit={(e: FormEvent) => {
                  e.preventDefault();
                  setPayError("");
                  setPaySuccess("");
                  payMutation.mutate();
                }}
              >
                <div className="row">
                  <strong className="text-sm">Record Payment</strong>
                  <button
                    type="button"
                    className="chip chip-sm"
                    onClick={() => setAmount(customer.currentBalance)}
                  >
                    Full
                  </button>
                </div>
                <label className="field">
                  <span>Amount (₹)</span>
                  <input
                    required
                    type="text"
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder={customer.currentBalance}
                  />
                </label>
                <div className="field">
                  <span>Paid via</span>
                  <div className="chip-group">
                    {PAY_METHODS.map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        className={`chip ${method === key ? "chip-active" : ""}`}
                        onClick={() => setMethod(key)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="field">
                  <span>Note (optional)</span>
                  <input
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Cash paid at counter"
                  />
                </label>
                {payError && (
                  <p className="alert alert-error" role="alert">
                    {payError}
                  </p>
                )}
                {paySuccess && (
                  <p className="alert alert-ok" role="status">
                    {paySuccess}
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

            {canManage && (
              <div className="sub-card">
                {!editing ? (
                  <div className="row">
                    <small>Customer settings</small>
                    <div className="table-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setEditName(customer.name);
                          setEditPhone(customer.phone ?? "");
                          setManageError("");
                          setEditing(true);
                        }}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setManageError("");
                          editMutation.mutate({ isActive: false });
                        }}
                      >
                        Deactivate
                      </button>
                    </div>
                  </div>
                ) : (
                  <form
                    className="auth-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      setManageError("");
                      editMutation.mutate({
                        name: editName.trim(),
                        phone: editPhone.trim() || null,
                      });
                    }}
                  >
                    <label className="field">
                      <span>Name</span>
                      <input
                        required
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                      />
                    </label>
                    <label className="field">
                      <span>Phone</span>
                      <input
                        value={editPhone}
                        onChange={(e) => setEditPhone(e.target.value)}
                      />
                    </label>
                    <div className="modal-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setEditing(false)}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="btn btn-primary btn-sm"
                        disabled={editMutation.isPending}
                      >
                        Save
                      </button>
                    </div>
                  </form>
                )}
                {manageError && (
                  <p className="alert alert-error mt-2" role="alert">
                    {manageError}
                  </p>
                )}
              </div>
            )}

            <div>
              <h3 className="pos-title mb-2">Ledger History</h3>
              {!detailQuery.data?.ledger.length ? (
                <small>No credit sales or payments yet.</small>
              ) : (
                <div className="timeline">
                  {detailQuery.data.ledger.map((entry) => {
                    const isCredit = entry.entryType === "CREDIT_SALE";
                    return (
                      <div key={entry.id} className="timeline-row">
                        <div>
                          <strong>
                            {isCredit ? "Credit Bill" : "Payment Received"}
                            {entry.billNumber ? ` · ${entry.billNumber}` : ""}
                          </strong>
                          <div className="meta-line">
                            {new Date(entry.createdAt).toLocaleString("en-IN")} ·{" "}
                            {entry.createdBy.name}
                            {entry.paymentMethod ? ` · ${entry.paymentMethod}` : ""}
                            {entry.note && entry.note !== entry.billNumber
                              ? ` · ${entry.note}`
                              : ""}
                          </div>
                        </div>
                        <strong className={isCredit ? "text-err" : "text-ok"}>
                          {isCredit ? "+" : "-"}
                          {formatInrString(entry.amount)}
                        </strong>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}

export default function Customers({
  businessId,
  businessName,
  role,
}: {
  businessId: string;
  businessName: string;
  role: Role;
}) {
  const canManage = role !== "EMPLOYEE";
  const queryClient = useQueryClient();
  const [searchText, setSearchText] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [onlyOwing, setOnlyOwing] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [addError, setAddError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(searchText.trim()), 180);
    return () => clearTimeout(t);
  }, [searchText]);

  const listQuery = useQuery({
    queryKey: ["customers-list", businessId, debouncedQ, onlyOwing],
    queryFn: () =>
      searchCustomers(businessId, debouncedQ, {
        hasBalance: onlyOwing,
        sort: onlyOwing ? "balance_desc" : "name",
      }),
  });

  const refreshAll = async (msg?: string) => {
    if (msg) setNotice(msg);
    await queryClient.invalidateQueries({
      queryKey: ["customers-list", businessId],
    });
    await queryClient.invalidateQueries({
      queryKey: ["customers", businessId],
    });
  };

  const addMutation = useMutation({
    mutationFn: () =>
      createCustomer(businessId, {
        name: newName.trim(),
        phone: newPhone.trim() || null,
      }),
    onSuccess: async (created) => {
      setNewName("");
      setNewPhone("");
      setAddError("");
      setAdding(false);
      await refreshAll(`Added customer ${created.name}.`);
    },
    onError: (err) => setAddError(errorMessage(err)),
  });

  return (
    <div className="stack">
      <section aria-labelledby="customers-heading">
        <div className="row flex-wrap mb-4">
          <div>
            <h2 id="customers-heading">Customers &amp; Udhaar</h2>
            <small>
              {businessName} · Total Pending:{" "}
              <strong>
                {formatInrString(listQuery.data?.summary.totalPending ?? "0.00")}
              </strong>
            </small>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setAddError("");
              setAdding(!adding);
            }}
          >
            <Plus size={16} aria-hidden /> Add Customer
          </button>
        </div>

        {adding && (
          <form
            className="sub-card mb-4 inv-form"
            onSubmit={(e) => {
              e.preventDefault();
              setAddError("");
              addMutation.mutate();
            }}
          >
            <label className="field">
              <span>Name</span>
              <input
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ramesh Verma"
              />
            </label>
            <label className="field">
              <span>Phone (optional)</span>
              <input
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="9876543210"
              />
            </label>
            {addError && (
              <p className="alert alert-error field-full" role="alert">
                {addError}
              </p>
            )}
            <div className="field-full modal-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setAdding(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={addMutation.isPending}
              >
                {addMutation.isPending ? "Saving…" : "Save Customer"}
              </button>
            </div>
          </form>
        )}

        <div className="inv-toolbar mb-3">
          <div className="search-bar">
            <Search size={16} aria-hidden />
            <input
              type="search"
              aria-label="Search customers"
              placeholder="Search name or phone…"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
            />
          </div>
          <div className="chip-group" role="group" aria-label="Filter customers">
            <button
              type="button"
              className={`chip ${!onlyOwing ? "chip-active" : ""}`}
              onClick={() => setOnlyOwing(false)}
            >
              All
            </button>
            <button
              type="button"
              className={`chip ${onlyOwing ? "chip-active" : ""}`}
              onClick={() => setOnlyOwing(true)}
            >
              Owes Balance
            </button>
          </div>
        </div>

        {notice && (
          <p className="alert alert-ok mb-3" role="status">
            {notice}
          </p>
        )}

        {listQuery.isLoading ? (
          <p>Loading customers…</p>
        ) : listQuery.isError ? (
          <p className="alert alert-error">Could not load customers.</p>
        ) : !listQuery.data?.customers.length ? (
          <p className="empty-box">No customers found.</p>
        ) : (
          <div className="overflow-auto" tabIndex={0}>
            <table aria-label="Customers">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Phone</th>
                  <th>Balance</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {listQuery.data.customers.map((c) => {
                  const owes = (parsePaise(c.currentBalance) ?? 0n) > 0n;
                  return (
                    <tr
                      key={c.id}
                      className="clickable-row"
                      onClick={() => setSelectedId(c.id)}
                    >
                      <td>
                        <strong>{c.name}</strong>
                      </td>
                      <td>{c.phone ?? "—"}</td>
                      <td>
                        <strong className={owes ? "text-err" : ""}>
                          {formatInrString(c.currentBalance)}
                        </strong>
                      </td>
                      <td style={{ textAlign: "right" }}>
                        {owes && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedId(c.id);
                            }}
                          >
                            Collect
                          </button>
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

      {selectedId && (
        <CustomerDrawer
          businessId={businessId}
          businessName={businessName}
          customerId={selectedId}
          canManage={canManage}
          onClose={() => setSelectedId(null)}
          onChanged={refreshAll}
        />
      )}
    </div>
  );
}
