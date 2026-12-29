import { useState } from "react";
import { api } from "../inventory/api";
import { useQuery } from "@tanstack/react-query";
import {
  ContactForm,
  Pager,
  person,
  useRead,
  useSave,
  type Contact,
} from "./common";
import { price } from "../sales/draft";
import { SupplierLedger, receiptInput, ReceiptFields } from "./Accounts";
type Order = {
  freight: string;
  payableTotal: string | null;
  id: string;
  reference: string;
  supplier: { name: string };
  invoice: string | null;
  invoiceDate: string | null;
  createdAt: string;
  receivedAt: string | null;
  total: string;
  items: {
    productId: string;
    product: Product;
    quantity: string;
    unitCost: string;
    freightShare: string | null;
    landedCost: string | null;
    amount: string;
  }[];
};
type Product = {
  id: string;
  name: string;
  unit: string;
  sku: string;
  purchasePrice: string;
};
export function Orders({
  base,
  directory,
}: {
  base: string;
  directory: boolean;
}) {
  const suppliers = base + "/operations/suppliers",
    path = base + "/operations/purchases";
  const { data, error } = useRead<Contact[]>(suppliers);
  const [edit, set] = useState<Contact | "new">(),
    [query, search] = useState(""),
    [selected, select] = useState(""),
    [creating, start] = useState(false),
    [page, go] = useState(1);
  const history = useRead<{ orders: Order[]; count: number }>(
    path +
      "?page=" +
      page +
      (query ? "&q=" + encodeURIComponent(query) : "") +
      (selected ? "&supplierId=" + selected : ""),
    !!data,
  );
  if (error) return <p role="alert">{error.message}</p>;
  if (!data) return <section>Loading suppliers…</section>;
  return (
    <>
      <section className="operations">
        <div className="row">
          <h2>{directory ? "Supplier directory" : "Purchase orders"}</h2>
          {directory ? (
            <button className="primary" onClick={() => set("new")}>
              + Supplier
            </button>
          ) : (
            <button
              className="primary"
              disabled={!data.length}
              onClick={() => start(true)}
            >
              + Purchase order
            </button>
          )}
        </div>
        {!data.length && (
          <p>Add a supplier in Suppliers before placing an order.</p>
        )}
        {edit ? (
          <ContactForm
            supplier
            base={suppliers}
            current={edit === "new" ? undefined : edit}
            close={() => set(undefined)}
          />
        ) : (
          directory &&
          data.map((c) => (
            <div key={c.id} className="row record">
              <div>
                <b>{person(c)}</b>
                <small>
                  {c.email} {c.address}
                </small>
                <small>
                  Lead time ·{" "}
                  {c.leadDays === null ? "Unknown" : c.leadDays + " days"}
                </small>
              </div>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => set(c)}>Edit</button>
                <button
                  onClick={() => {
                    select(c.id);
                    search("");
                    go(1);
                    document.getElementById("supplier-history")?.focus();
                  }}
                >
                  View purchases
                </button>
              </div>
            </div>
          ))
        )}
        {creating && (
          <NewOrder
            base={base}
            suppliers={data}
            close={() => {
              start(false);
              go(1);
              select("");
              search("");
            }}
          />
        )}
      </section>
      <section className="operations">
        <div className="row">
          <h2 tabIndex={-1} id="supplier-history">
            Purchase history
          </h2>
          <select
            aria-label="Filter supplier"
            value={selected}
            onChange={(e) => {
              select(e.target.value);
              go(1);
            }}
          >
            <option value="">All suppliers</option>
            {data.map((c) => (
              <option key={c.id} value={c.id}>
                {person(c)}
              </option>
            ))}
          </select>
        </div>
        <form
          className="lookup mt-3"
          key={query}
          onSubmit={(e) => {
            e.preventDefault();
            search(
              String(new FormData(e.currentTarget).get("query") ?? "").trim(),
            );
            go(1);
          }}
        >
          <input
            type="search"
            aria-label="Find supplier invoice or order"
            placeholder="Supplier invoice or order reference"
            name="query"
            maxLength={80}
            defaultValue={query}
            onChange={(e) => {
              if (!e.target.value) {
                search("");
                go(1);
              }
            }}
          />
          <button>Search</button>
        </form>
        {selected && (
          <SupplierLedger
            key={selected}
            path={suppliers + "/" + selected + "/ledger"}
            orders={path}
          />
        )}{" "}
        {history.error ? (
          <p role="alert">{history.error.message}</p>
        ) : !history.data ? (
          "Loading orders…"
        ) : (
          <>
            {!history.data.count && (
              <p>
                {query
                  ? "No matching supplier invoices or orders."
                  : "No orders yet."}
              </p>
            )}
            {history.data.orders.map((order) => (
              <OrderCard
                key={order.id}
                path={path}
                order={order}
                allowReceive={!directory}
              />
            ))}
            <Pager count={history.data.count} page={page} go={go} />
          </>
        )}
      </section>
    </>
  );
}
function NewOrder({
  base,
  suppliers,
  close,
}: {
  base: string;
  suppliers: Contact[];
  close: () => void;
}) {
  const products = useQuery({
    queryKey: ["inventory", base, "purchase"],
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      const all: Product[] = [];
      for (let page = 1; ; page++) {
        const result = await api<{ items: Product[]; total: number }>(
          base + "/inventory/products?page=" + page,
        );
        all.push(...result.items);
        if (all.length >= result.total || !result.items.length) return all;
      }
    },
  });
  const [direct, toggle] = useState(false);
  const [ids, update] = useState<string[]>([]);
  const save = useSave(base + "/operations/purchases", close);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const values = new FormData(e.currentTarget);
        save.mutate({
          receipt: direct ? receiptInput(values) : undefined,
          reference: values.get("reference"),
          supplierId: values.get("supplierId"),
          items: ids.map((productId) => ({
            productId,
            quantity: values.get("qty" + productId),
            unitCost: values.get("cost" + productId),
          })),
        });
      }}
    >
      <div className="fields">
        <label>
          Order reference
          <input name="reference" required maxLength={80} />
        </label>
        <label>
          Supplier
          <select required name="supplierId">
            <option value="">Choose supplier</option>
            {suppliers.map((c) => (
              <option key={c.id} value={c.id}>
                {person(c)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {products.error && <p role="alert">{products.error.message}</p>}
      <label>
        Add a product
        <select
          value=""
          disabled={!products.data || ids.length >= 50}
          onChange={(e) => update([...ids, e.target.value])}
        >
          <option value="">Choose product</option>
          {products.data
            ?.filter((p) => !ids.includes(p.id))
            .map((p) => (
              <option value={p.id} key={p.id}>
                {p.name} · {p.sku}
              </option>
            ))}
        </select>
      </label>
      {ids.map((id) => {
        const p = products.data?.find((p) => p.id === id);
        return (
          <div className="record" key={id}>
            <div className="row">
              <b>
                {p?.name} · {p?.sku}
              </b>
              <button
                type="button"
                onClick={() => update(ids.filter((k) => k !== id))}
              >
                Remove
              </button>
            </div>
            <div className="fields">
              <label>
                Quantity ({p?.unit})
                <input
                  name={"qty" + id}
                  required
                  inputMode="decimal"
                  pattern="[0-9]{1,12}([.][0-9]{1,3})?"
                />
              </label>
              <label>
                Supplier unit price (₹)
                <input
                  name={"cost" + id}
                  required
                  defaultValue={p?.purchasePrice}
                  inputMode="decimal"
                  pattern="[0-9]{1,12}([.][0-9]{1,2})?"
                />
              </label>
            </div>
          </div>
        );
      })}
      <label>
        <input
          type="checkbox"
          checked={direct}
          onChange={(e) => toggle(e.target.checked)}
        />{" "}
        Receive wholesale invoice now
      </label>
      {direct && (
        <>
          <ReceiptFields />
          <p>This adds stock and replaces current unit costs.</p>
        </>
      )}
      {save.error && <p role="alert">{save.error.message}</p>}
      <div className="flex gap-2">
        <button className="primary" disabled={!ids.length || save.isPending}>
          {direct ? "Receive and post invoice" : "Place order"}
        </button>
        <button type="button" onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  );
}
function OrderCard({
  order: o,
  path,
  allowReceive,
}: {
  order: Order;
  path: string;
  allowReceive: boolean;
}) {
  const receive = useSave(path + "/" + o.id + "/receive", () => {});
  return (
    <article className="record">
      <div className="row">
        <b>
          {o.reference} · {o.supplier.name}
        </b>
        <b>{price(o.payableTotal ?? o.total)}</b>
      </div>
      <small>
        Ordered {o.createdAt.slice(0, 10)} ·{" "}
        {o.receivedAt
          ? "Received " +
            o.receivedAt.slice(0, 10) +
            " · Invoice " +
            o.invoice +
            " · " +
            o.invoiceDate?.slice(0, 10)
          : "Awaiting delivery"}
      </small>
      {o.receivedAt && (
        <p>
          {o.payableTotal
            ? "Goods " + price(o.total) + " · Freight " + price(o.freight)
            : "Earlier invoice · Payment history unverified"}
        </p>
      )}
      {o.items.map((i) => (
        <p key={i.productId}>
          {i.product.name} ({i.product.sku}) · {i.quantity} {i.product.unit} ×{" "}
          {price(i.unitCost)} = {price(i.amount)}{" "}
          {i.landedCost &&
            i.freightShare &&
            " · Freight " +
              price(i.freightShare) +
              " · Landed unit cost " +
              price(i.landedCost)}
        </p>
      ))}
      {!o.receivedAt && allowReceive && (
        <details>
          <summary>Receive full order</summary>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              receive.mutate(receiptInput(new FormData(e.currentTarget)));
            }}
          >
            <ReceiptFields />
            <p>
              Confirm all quantities arrived. This adds stock and replaces
              current unit costs.
            </p>
            {receive.error && <p role="alert">{receive.error.message}</p>}
            <button
              className="primary"
              disabled={receive.isPending || receive.isSuccess}
            >
              Confirm full receipt
            </button>
          </form>
        </details>
      )}
    </article>
  );
}
