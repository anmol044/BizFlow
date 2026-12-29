import { useRef, useState } from "react";
import { price, paise, decimal } from "../sales/draft";
import { whatsappLink, stamp } from "../sales/shareReceipt";
import { useRead, useSave } from "./common";

export type Credit = {
  balance: string;
  storeCredit: string;
  collections: {
    id: string;
    createdAt: string;
    amount: string;
    method: string;
    creditDelta: string;
    allocations: { number: string; amount: string }[];
  }[];
};
function usePosting(path: string) {
  const [key, reset] = useState(() => crypto.randomUUID());
  const last = useRef<{ data: string; requestId: string } | null>(null);
  const save = useSave(path, () => {
    last.current = null;
    reset(crypto.randomUUID());
  });
  function submit(data: object) {
    const serialized = JSON.stringify(data);
    if (last.current?.data !== serialized)
      last.current = { data: serialized, requestId: crypto.randomUUID() };
    save.mutate({ ...data, requestId: last.current.requestId });
  }
  return { key, save, submit };
}
export function CreditPanel({
  path,
  name,
  data,
}: {
  path: string;
  name: string;
  data: Credit;
}) {
  const { key, save, submit } = usePosting(path);
  const [amount, set] = useState(""),
    [method, choose] = useState("CASH");
  const due = paise(data.balance)!,
    credit = paise(data.storeCredit)!,
    value = paise(amount) ?? 0n;
  const apply = method === "STORE_CREDIT";
  const draft =
    "Hello " +
    name +
    ", your outstanding invoice balance is " +
    price(data.balance) +
    "." +
    (credit
      ? " Available store credit: " + price(data.storeCredit) + "."
      : "") +
    " Please contact us to reconcile your account. Thank you.";
  return (
    <div className="record">
      <h3>Store credit · {price(data.storeCredit)}</h3>
      <form
        key={key}
        onSubmit={(e) => {
          e.preventDefault();
          submit({ method, amount });
        }}
      >
        <div className="fields">
          <label>
            Collection method
            <select value={method} onChange={(e) => choose(e.target.value)}>
              <option value="CASH">Cash</option>
              <option>UPI</option>
              <option value="CARD">Card</option>
              <option value="STORE_CREDIT">Apply store credit</option>
            </select>
          </label>
          <label>
            Amount (₹)
            <input
              required
              inputMode="decimal"
              pattern="[0-9]{1,26}([.][0-9]{1,2})?"
              value={amount}
              onChange={(e) => set(e.target.value)}
            />
          </label>
        </div>
        <p aria-live="polite">
          Oldest invoices first.{" "}
          {apply
            ? "Cannot exceed store credit or outstanding balance."
            : value > due
              ? price(decimal(value - due)) + " will become store credit."
              : "Any excess becomes store credit."}
        </p>
        {save.error && <p role="alert">{save.error.message}</p>}
        <button
          className="primary"
          disabled={
            save.isPending ||
            save.isSuccess ||
            !value ||
            (apply && (value > due || value > credit))
          }
        >
          {apply ? "Use credit" : "Record collection"}
        </button>
        {save.isSuccess && (
          <p role="status">
            Recorded.{" "}
            <button
              type="button"
              onClick={() => {
                set("");
                save.reset();
              }}
            >
              New entry
            </button>
          </p>
        )}
      </form>
      {due > 0n && (
        <details>
          <summary>Review WhatsApp reminder</summary>
          <p>{draft}</p>
          <a href={whatsappLink(draft)} target="_blank" rel="noreferrer">
            Open WhatsApp and choose recipient
          </a>
        </details>
      )}
      <details>
        <summary>
          Collection and credit history ({data.collections.length})
        </summary>
        {data.collections.map((c) => (
          <p key={c.id}>
            {stamp(c.createdAt)} · {c.method.replace("_", " ")}{" "}
            {price(c.amount)} · Credit change{" "}
            {c.creditDelta.startsWith("-") ? "−" : "+"}
            {price(c.creditDelta.replace("-", ""))}{" "}
            {c.allocations
              .map((a) => a.number + " " + price(a.amount))
              .join(", ")}
          </p>
        ))}
      </details>
    </div>
  );
}
export function SplitFields() {
  return (
    <div className="fields">
      {["cash", "upi", "card"].map((k) => (
        <label key={k}>
          {k.toUpperCase()} (₹)
          <input
            name={k}
            inputMode="decimal"
            pattern="[0-9]{1,26}([.][0-9]{1,2})?"
          />
        </label>
      ))}
    </div>
  );
}
function parts(f: FormData) {
  return {
    cash: f.get("cash") || "0",
    upi: f.get("upi") || "0",
    card: f.get("card") || "0",
  };
}
export function receiptInput(f: FormData) {
  return {
    invoice: f.get("invoice"),
    invoiceDate: f.get("invoiceDate"),
    dueDate: f.get("dueDate") || undefined,
    freight: f.get("freight") || "0",
    payment: parts(f),
  };
}
export function ReceiptFields() {
  return (
    <>
      <div className="fields">
        <label>
          Supplier invoice number
          <input name="invoice" required maxLength={80} />
        </label>
        <label>
          Invoice date
          <input name="invoiceDate" type="date" required />
        </label>
        <label>
          Payment due date
          <input name="dueDate" type="date" />
        </label>
        <label>
          Freight (₹)
          <input
            name="freight"
            inputMode="decimal"
            pattern="[0-9]{1,26}([.][0-9]{1,2})?"
          />
        </label>
      </div>
      <p>
        Paid on receipt. Leave blank for supplier credit. Freight is allocated
        by line value.
      </p>
      <SplitFields />
    </>
  );
}
type Payable = {
  balance: string;
  rows: {
    id: string;
    invoice: string;
    dueDate: string | null;
    payableTotal: string | null;
    due: string | null;
    paid: string | null;
    payments: {
      id: string;
      createdAt: string;
      cash: string;
      upi: string;
      card: string;
    }[];
  }[];
};
function Pay({ path }: { path: string }) {
  const { key, save, submit } = usePosting(path);
  return (
    <form
      key={key}
      onSubmit={(e) => {
        e.preventDefault();
        submit(parts(new FormData(e.currentTarget)));
      }}
    >
      <SplitFields />
      {save.error && <p role="alert">{save.error.message}</p>}
      <button disabled={save.isPending}>Record supplier payment</button>
      {save.isSuccess && <p role="status">Payment recorded</p>}
    </form>
  );
}
export function SupplierLedger({
  path,
  orders,
}: {
  path: string;
  orders: string;
}) {
  const { data, error } = useRead<Payable>(path);
  if (error) return <p role="alert">{error.message}</p>;
  if (!data) return <p>Loading payables…</p>;
  return (
    <section className="record">
      <h3>Supplier payable · {price(data.balance)}</h3>
      {data.rows.map((o) => (
        <details key={o.id}>
          <summary>
            {o.invoice} ·{" "}
            {o.due === null
              ? "Unverified history · excluded"
              : "Due " + price(o.due)}{" "}
            {o.dueDate?.slice(0, 10)}
          </summary>
          {o.payableTotal && o.paid && (
            <p>
              Invoice {price(o.payableTotal)} · Paid {price(o.paid)}
            </p>
          )}
          {o.payments.map((p) => (
            <p key={p.id}>
              {stamp(p.createdAt)} · Cash {price(p.cash)} · UPI {price(p.upi)} ·
              Card {price(p.card)}
            </p>
          ))}
          {o.due && paise(o.due)! > 0n && (
            <Pay path={orders + "/" + o.id + "/payments"} />
          )}
        </details>
      ))}
    </section>
  );
}
