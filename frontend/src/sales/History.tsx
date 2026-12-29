import { Notes, Cancellations, type Note, type RequestRow } from "./AfterSale";
import { ReturnDraft } from "./ReturnDraft";
import { useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../inventory/api";
import { price, paise } from "./draft";
import { ReceiptTools } from "./ReceiptTools";
import { methods } from "./Checkout";
export type Summary = {
  id: string;
  number: string;
  customer: string;
  dueDate?: string;
  status: string;
  total: string;
  paid: string;
  due: string;
  createdAt: string;
};
export type Invoice = Summary & {
  originalTotal?: string;
  notes?: Note[];
  cancellations?: RequestRow[];
  exchangeSource?: { number: string };
  seller: string;
  address: string | null;
  sellerPhone: string | null;
  sellerGstin: string | null;
  receiptTagline: string | null;
  receiptFooter: string | null;
  amountWords: string;
  cancelledAt: string | null;
  cashTendered?: string;
  cashChange: string;
  reason: string | null;
  items: {
    productId?: string;
    remaining?: string;
    sku: string;
    name: string;
    price: string;
    unit: string;
    quantity: string;
    tax: string;
    taxRate: string;
    discount: string;
    amount: string;
  }[];
  payments: { id: string; createdAt: string; amount: string; method: string }[];
};
type View = { base: string; open: (id: string) => void };
export function History({ base, open }: View) {
  const [q, search] = useState(""),
    [scope, filter] = useState("all"),
    [page, go] = useState(1);
  const { data, error } = useQuery({
    queryKey: ["sales", base, q, page, scope],
    queryFn: () =>
      api<{ rows: Summary[]; count: number }>(
        base + "?" + new URLSearchParams({ q, scope, page: String(page) }),
      ),
    gcTime: 0,
    retry: false,
  });
  return (
    <section>
      <div className="row">
        <h2>Invoice history</h2>
        <select
          aria-label="Payment status"
          value={scope}
          onChange={(e) => {
            filter(e.target.value);
            go(1);
          }}
        >
          {[
            "All",
            "Paid",
            "Partial",
            "Credit",
            "Overdue",
            "Cancelled",
            "Requests",
            "Returns",
          ].map((label) => (
            <option key={label} value={label.toLowerCase()}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <form
        className="catalog-search"
        onSubmit={(e) => {
          e.preventDefault();
          search(String(new FormData(e.currentTarget).get("q")));
          go(1);
        }}
      >
        <input
          type="search"
          onChange={(e) => {
            if (!e.target.value) {
              search("");
              go(1);
            }
          }}
          aria-label="Search invoices"
          name="q"
          maxLength={120}
          placeholder="Invoice number, customer, SKU or product"
        />
        <button>Search</button>
      </form>
      {error ? (
        <p role="alert">{error.message}</p>
      ) : !data ? (
        <p>Loading invoices…</p>
      ) : !data.rows.length ? (
        <p>No matching invoices.</p>
      ) : (
        data.rows.map((s) => (
          <div className="row entry" key={s.id}>
            <div>
              <b>
                {s.number} · {s.customer || "Walk-in"}
              </b>
              <small>{new Date(s.createdAt).toLocaleString("en-IN")}</small>
            </div>
            <span>
              {price(s.total)} · {s.status}
            </span>
            <button
              aria-label={"View invoice " + s.number}
              onClick={() => open(s.id)}
            >
              View invoice
            </button>
          </div>
        ))
      )}
      {data && data.count > 20 && (
        <div className="row mt-4">
          <button disabled={page === 1} onClick={() => go(page - 1)}>
            Previous
          </button>
          {page}
          <button
            disabled={page * 20 >= data.count}
            onClick={() => go(page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}
export function Receipt({ base, id }: { base: string; id: string }) {
  const path = base + "/" + id,
    cache = useQueryClient(),
    key = useRef(crypto.randomUUID());
  const { data: s, error } = useQuery({
    queryKey: ["sales", path],
    queryFn: () => api<Invoice>(path),
    gcTime: 0,
    retry: false,
  });
  const role = useQuery({
    queryKey: ["sales", base, "role"],
    queryFn: () => api<{ role: string }>(base.slice(0, -9)),
    gcTime: 0,
  });
  const change = useMutation({
    mutationFn: (data: Record<string, FormDataEntryValue>) =>
      api<Invoice>(
        path + ("reason" in data ? "/cancel" : "/payments"),
        "POST",
        "reason" in data ? data : { ...data, requestId: key.current },
      ),
    onSuccess: (updated) => {
      key.current = crypto.randomUUID();
      cache.setQueryData(["sales", path], updated);
      void cache.invalidateQueries({ queryKey: ["sales", base] });
      void cache.invalidateQueries({ queryKey: ["financial"] });
      void cache.invalidateQueries({ queryKey: ["activity"] });
      void cache.invalidateQueries({ queryKey: ["operations"] });
      void cache.invalidateQueries({ queryKey: ["collections", base] });
      void cache.invalidateQueries({ queryKey: ["inventory"] });
    },
  });
  const manage = ["OWNER", "MANAGER"].includes(role.data?.role ?? "");
  const pending = s?.cancellations?.some((r) => r.status === "PENDING");
  const eligible =
    !pending && !s?.cancelledAt && !s?.originalTotal && !s?.exchangeSource;
  const items =
    s?.items
      .map((i) => ({ ...i, quantity: i.remaining ?? i.quantity }))
      .filter((i) => Number(i.quantity) > 0) ?? [];
  if (!s) return <section>{error?.message ?? "Loading invoice…"}</section>;
  return (
    <section>
      <div className="row">
        <h2>
          {s.number} · {s.status}
        </h2>
      </div>
      <ReceiptTools bill={s} path={path} />
      {s.exchangeSource && <p>Replacement for {s.exchangeSource.number}</p>}
      <Notes notes={s.notes ?? []} />
      {role.data && (
        <Cancellations
          key={s.id}
          path={path}
          rows={s.cancellations ?? []}
          manage={manage}
          eligible={eligible}
        />
      )}
      {manage && !pending && !s.cancelledAt && items.length > 0 && (
        <ReturnDraft
          base={base}
          path={path}
          key={s.id + (s.notes?.length ?? 0)}
          items={items}
        />
      )}
      {change.error && <p role="alert">{change.error.message}</p>}
      {paise(s.due)! > 0n && (
        <form
          key={s.due}
          className="fields mb-4"
          onSubmit={(e) => {
            e.preventDefault();
            change.mutate(Object.fromEntries(new FormData(e.currentTarget)));
          }}
        >
          <label>
            Received (₹)
            <input
              required
              name="amount"
              inputMode="decimal"
              defaultValue={s.due}
            />
          </label>
          <label>
            Method
            <select name="method">
              {methods.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          <button className="primary" disabled={change.isPending}>
            Record payment
          </button>
        </form>
      )}
      {eligible && manage && (
        <details className="mt-5">
          <summary className="cancel">Cancel invoice</summary>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              change.mutate(Object.fromEntries(new FormData(e.currentTarget)));
            }}
          >
            <p>
              This restores stock and reverses recorded payments. Handle money
              refunds separately.
            </p>
            <label>
              Reason
              <input name="reason" required maxLength={200} />
            </label>
            <button disabled={change.isPending}>Confirm cancellation</button>
          </form>
        </details>
      )}
    </section>
  );
}
