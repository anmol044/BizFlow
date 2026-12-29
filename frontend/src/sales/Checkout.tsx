import { useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { calculate, decimal, price, toInput, type Line } from "./draft";
import { api } from "../inventory/api";
import { person, useRead, type Customers } from "../operations/common";
import { methods, empty, tender, type Mode } from "./tender";
import type { Held } from "./Parked";
export { methods } from "./tender";
const format = (value: bigint) => price(decimal(value));
export default function Checkout({
  base,
  lines,
  issued,
  scanning,
  busy,
  held,
  parked,
}: {
  base: string;
  lines: Line[];
  issued: (id: string) => void;
  scanning: boolean;
  busy: (pending: boolean) => void;
  held?: Held;
  parked: () => void;
}) {
  const [customer, name] = useState(held?.customer ?? ""),
    [lookup, toggle] = useState(!!held?.customerId),
    [customerId, select] = useState(held?.customerId ?? ""),
    [dueDate, date] = useState(held?.dueDate ?? "");
  const [mode, choose] = useState<Mode>("CASH"),
    [values, set] = useState(empty);
  const key = useRef(held?.requestId ?? crypto.randomUUID());
  const profiles = useRead<Customers>(
    base.slice(0, -9) + "/operations/customers",
    lookup,
  );
  const rows = lines.map(calculate);
  const total = rows.reduce((sum, r) => sum + (r?.total ?? 0n), 0n);
  const tax = rows.reduce((sum, r) => sum + (r?.tax ?? 0n), 0n);
  const payment = tender(total, mode, values);
  const due = payment.due ?? 0n;
  const validLines = !scanning && rows.every(Boolean);
  const valid =
    validLines &&
    !!payment.body &&
    (lookup
      ? !!customerId && profiles.data?.rows.some((c) => c.id === customerId)
      : !due);
  const save = useMutation({
    mutationFn: async (park: boolean) => {
      const draft = {
        requestId: key.current,
        revision: held?.revision,
        customer: lookup ? "" : customer,
        customerId: lookup ? customerId || undefined : undefined,
        dueDate: park || due ? dueDate || undefined : undefined,
        lines: toInput(lines),
      };
      return api<{ id: string }>(
        base + (park ? "/parked" : ""),
        "POST",
        park ? draft : { ...draft, tender: payment.body },
      );
    },
    onMutate: () => busy(true),
    onSuccess: (result, park) => (park ? parked() : issued(result.id)),
    onSettled: () => busy(false),
  });
  const park = () => {
    if (!validLines || save.isPending) return;
    if (
      Object.values(values).some(Boolean) &&
      !window.confirm(
        "Park items and customer only? Enter payments again when you resume.",
      )
    )
      return;
    save.mutate(true);
  };
  return (
    <form
      className="tender"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && !save.isPending) save.mutate(false);
      }}
    >
      {rows.every(Boolean) && (
        <>
          <div className="row">
            <span>Tax included in total</span>
            {format(tax)}
          </div>
          <div className="row text-xl">
            <b>Invoice total</b>
            <b>{format(total)}</b>
          </div>
        </>
      )}
      <button
        id="pos-park"
        type="button"
        disabled={!validLines || save.isPending}
        onClick={park}
      >
        {held ? "Update parked bill" : "Park bill"}
      </button>
      <label>
        Payment method
        <select
          id="pos-payment"
          value={mode}
          onChange={(e) => {
            choose(e.target.value as Mode);
            set(empty);
          }}
        >
          <option value="CASH">Cash</option>
          <option value="UPI">UPI</option>
          <option value="CARD">Card</option>
          <option value="SPLIT">Split payment</option>
          <option value="CREDIT">Udhaar · full credit</option>
        </select>
      </label>
      {mode !== "CREDIT" && (
        <div className="payment-fields">
          {methods
            .filter((m) => m === mode || mode === "SPLIT")
            .map((m) => (
              <label key={m}>
                {m === "CASH" ? "Cash received" : m === "CARD" ? "Card" : "UPI"}{" "}
                (₹)
                <input
                  inputMode="decimal"
                  maxLength={31}
                  value={values[m]}
                  placeholder={mode === "SPLIT" ? "0.00" : decimal(total)}
                  onChange={(e) => set({ ...values, [m]: e.target.value })}
                />
              </label>
            ))}
        </div>
      )}
      {mode !== "SPLIT" && mode !== "CREDIT" && (
        <small>Leave blank for full payment.</small>
      )}
      {validLines && payment.error && <p role="alert">{payment.error}</p>}
      {validLines && payment.body && (
        <div className="payment-summary" aria-live="polite">
          <div className="row">
            <span>Net paid</span>
            <b>{format(total - due)}</b>
          </div>
          {payment.change > 0n && (
            <div className="row">
              <b>Return cash</b>
              <b>{format(payment.change)}</b>
            </div>
          )}
          {due > 0n && (
            <div className="row">
              <b>Udhaar</b>
              <b>{format(due)}</b>
            </div>
          )}
        </div>
      )}
      <button type="button" onClick={() => toggle(!lookup)}>
        {lookup ? "Enter name manually" : "Choose customer profile"}
      </button>
      {lookup ? (
        <>
          <label>
            Customer profile
            <select value={customerId} onChange={(e) => select(e.target.value)}>
              <option value="">Select a profile</option>
              {profiles.data?.rows.map((c) => (
                <option key={c.id} value={c.id}>
                  {person(c)}
                </option>
              ))}
            </select>
          </label>
          {profiles.error && <p role="alert">{profiles.error.message}</p>}
        </>
      ) : (
        <label>
          Customer name
          <input
            maxLength={120}
            value={customer}
            onChange={(e) => name(e.target.value)}
            placeholder="Optional for paid bills"
          />
        </label>
      )}
      {due > 0n && (
        <>
          {!valid && validLines && (
            <p role="status">Choose a saved customer profile for Udhaar.</p>
          )}
          <label>
            Due date (optional)
            <input
              type="date"
              value={dueDate}
              onChange={(e) => date(e.target.value)}
            />
          </label>
        </>
      )}
      {save.error && (
        <p role="alert">
          {save.error.message}. Check invoice history and parked bills before
          retrying.
        </p>
      )}
      <small>
        Record only confirmed payments. No money is transferred here.
      </small>
      <button className="primary" disabled={!valid || save.isPending}>
        {save.isPending ? "Saving…" : "Issue invoice"}
      </button>
    </form>
  );
}
