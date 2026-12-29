import { Scanner } from "./Scanner";
import { scanItem, stepQuantity } from "./draft";
import { useState, useRef, useCallback, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Parked, { type Held } from "./Parked";
import Checkout from "./Checkout";
import { History, Receipt } from "./History";
import { calculate, decimal } from "./draft";
import { Link } from "react-router-dom";
import { Plus, Trash2, ShoppingBasket } from "lucide-react";
import Workspace from "../inventory/Workspace";
import { api } from "../inventory/api";
import { add, issue, price, type Line, type Item } from "./draft";
import "./sales.css";
export default function Sales() {
  return (
    <Workspace title="Sales & Billing">
      {(id) => <Billing key={id} id={id} />}
    </Workspace>
  );
}
export function Billing({ id }: { id: string }) {
  const [view, open] = useState("draft");
  const base = "/businesses/" + id + "/invoices";
  const cache = useQueryClient();
  const [lines, renderLines] = useState<Line[]>([]);
  const cart = useRef<Line[]>([]);
  const setLines = useCallback((value: Line[] | ((rows: Line[]) => Line[])) => {
    const rows = typeof value === "function" ? value(cart.current) : value;
    cart.current = rows;
    renderLines(rows);
  }, []);
  const [held, setHeld] = useState<Held>();
  const [notice, notify] = useState("");
  function clear() {
    setHeld(undefined);
    setLines([]);
    void cache.invalidateQueries({ queryKey: ["parked", base] });
  }
  const [issuing, setIssuing] = useState(false);
  const [scanning, setScanning] = useState(false);
  const addScan = useCallback(
    (product: Item) => setLines((rows) => scanItem(rows, product)),
    [setLines],
  );
  useEffect(() => {
    if (view !== "draft") return;
    function shortcut(e: KeyboardEvent) {
      if (
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.repeat ||
        e.isComposing ||
        document.querySelector("dialog[open]")
      )
        return;
      if (
        e.key === "/" &&
        e.target instanceof HTMLElement &&
        e.target.closest("input,textarea,select,[contenteditable]")
      )
        return;
      const selector = (
        {
          F4: "#pos-park",
          F2: "#pos-barcode",
          "/": ".billing input[name=q]",

          F8: "#pos-payment",
        } as Record<string, string>
      )[e.key];
      if (!selector) return;
      e.preventDefault();
      const element = document.querySelector<HTMLElement>(selector);
      if (e.key === "F4") element?.click();
      else {
        element?.focus();
        if (element instanceof HTMLInputElement) element.select();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [view]);
  const [q, search] = useState(""),
    [page, go] = useState(1);
  const params = new URLSearchParams({ q, page: String(page) });
  const { data, error, refetch, isFetching } = useQuery({
    queryKey: ["inventory", id, "billing", q, page],
    queryFn: () =>
      api<{ items: Item[]; total: number }>(
        "/businesses/" + id + "/inventory/products?" + params,
      ),
    retry: false,
    gcTime: 0,
  });
  return (
    <div className="sales" inert={issuing} aria-busy={issuing}>
      {view === "draft" && (
        <p className="pos-keys">
          <kbd>F2</kbd> Barcode <kbd>/</kbd> Search <kbd>F4</kbd> Park{" "}
          <kbd>F8</kbd> Payment
        </p>
      )}
      <div className="flex gap-2 mb-4">
        <button aria-pressed={view === "draft"} onClick={() => open("draft")}>
          New invoice
        </button>
        <button
          aria-pressed={view === "history"}
          onClick={() => open("history")}
        >
          Invoice history
        </button>
      </div>
      {view === "draft" && (
        <>
          <Parked
            base={base}
            disabled={!!lines.length || issuing || scanning}
            busy={setIssuing}
            resume={(bill) => {
              setHeld(bill);
              setLines(bill.lines);
              notify("");
            }}
          />
          {notice && !lines.length && (
            <p role="status" className="payment-summary mb-3">
              {notice}
            </p>
          )}
          {held && lines.length > 0 && (
            <div className="payment-summary mb-3">
              <div className="row">
                <b>Resumed bill · {held.requestId.slice(0, 8)}</b>
                <button
                  disabled={scanning}
                  onClick={() => {
                    if (
                      window.confirm(
                        "Leave this draft? The last parked version stays saved.",
                      )
                    ) {
                      clear();
                      notify("Parked version retained.");
                    }
                  }}
                >
                  Leave draft
                </button>
              </div>
              {held.lines.some((l) => l.priceChanged) && (
                <p role="alert">
                  Prices changed while parked. Review current prices before
                  payment.
                </p>
              )}
            </div>
          )}
        </>
      )}
      {view === "history" ? (
        <History base={base} open={open} />
      ) : view !== "draft" ? (
        <Receipt key={view} id={view} base={base} />
      ) : null}
      <div
        className="billing"
        style={{ display: view === "draft" ? "grid" : "none" }}
      >
        <section>
          <div className="row">
            <h2>Product catalog</h2>
            <button onClick={() => refetch()} disabled={isFetching}>
              Refresh
            </button>
          </div>
          {view === "draft" && !issuing && (
            <Scanner id={id} addItem={addScan} busy={setScanning} />
          )}
          {scanning && <small role="status">Checking barcode…</small>}
          <form
            className="catalog-search"
            onSubmit={(e) => {
              e.preventDefault();
              search(String(new FormData(e.currentTarget).get("q")).trim());
              go(1);
            }}
          >
            <input
              name="q"
              aria-label="Search products"
              placeholder="Product, SKU or barcode"
              type="search"
              maxLength={100}
              onChange={(e) => {
                if (!e.target.value) {
                  search("");
                  go(1);
                }
              }}
            />
            <button className="primary">Search</button>
          </form>
          {error ? (
            <p role="alert">{error.message}</p>
          ) : !data ? (
            <p role="status">Loading products…</p>
          ) : !data.total ? (
            <p>
              {q ? "No products match your search." : "Your catalog is empty."}{" "}
              <Link className="underline" to="/inventory">
                Open inventory
              </Link>
            </p>
          ) : (
            data.items.map((p) => {
              const selected = lines.some((l) => l.product.id === p.id);
              return (
                <div className="row entry" key={p.id}>
                  <div>
                    <b>{p.name}</b>
                    <small>
                      {p.sku} {p.packLabel} · {p.stock} {p.unit} available
                    </small>
                  </div>
                  <span>{price(p.sellingPrice)}</span>
                  <button
                    aria-label={"Add " + p.name}
                    disabled={selected || lines.length >= 50 || p.stock === "0"}
                    onClick={() => setLines((old) => add(old, p))}
                  >
                    {selected ? (
                      "Added"
                    ) : p.stock === "0" ? (
                      "Sold out"
                    ) : (
                      <Plus size={17} />
                    )}
                  </button>
                </div>
              );
            })
          )}
          {data && (page > 1 || data.total > 25) && (
            <div className="row mt-4">
              <button disabled={page === 1} onClick={() => go(page - 1)}>
                Previous
              </button>
              Page {page}
              <button
                disabled={page * 25 >= data.total}
                onClick={() => go(page + 1)}
              >
                Next
              </button>
            </div>
          )}
        </section>
        <section>
          <div className="row">
            <h2>Invoice draft · {lines.length}</h2>
            <ShoppingBasket size={20} />
          </div>
          <p className="hint">
            Stock and prices are checked again when you issue the invoice.
          </p>
          {!lines.length ? (
            <p className="empty">Add products from the catalog to begin.</p>
          ) : (
            lines.map((line) => {
              const p = line.product;
              const warning = issue(line);
              const amounts = calculate(line);
              return (
                <div className="entry" key={p.id}>
                  <div className="row">
                    <b>{p.name}</b>
                    <button
                      aria-label={"Remove " + p.name}
                      onClick={() => {
                        if (lines.length === 1) {
                          clear();
                          notify(held ? "Original parked bill retained." : "");
                        } else
                          setLines((old) =>
                            old.filter((l) => l.product.id !== p.id),
                          );
                      }}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <small>
                    {price(p.sellingPrice)} / {p.unit} · {p.stock} available
                  </small>
                  <div className="pos-quantity">
                    <button
                      aria-label={"Decrease " + p.name + " by one " + p.unit}
                      disabled={!stepQuantity(line, -1)}
                      onClick={() =>
                        setLines(
                          lines.map((l) =>
                            l === line
                              ? { ...l, quantity: stepQuantity(l, -1)! }
                              : l,
                          ),
                        )
                      }
                    >
                      −
                    </button>
                    <label>
                      Quantity ({p.unit})
                      <input
                        aria-label={"Quantity for " + p.name}
                        inputMode="decimal"
                        value={line.quantity}
                        maxLength={16}
                        aria-invalid={!!warning}
                        onChange={(e) =>
                          setLines(
                            lines.map((l) =>
                              l === line
                                ? { ...l, quantity: e.target.value }
                                : l,
                            ),
                          )
                        }
                      />
                    </label>
                    <button
                      aria-label={"Increase " + p.name + " by one " + p.unit}
                      disabled={!stepQuantity(line, 1)}
                      onClick={() =>
                        setLines(
                          lines.map((l) =>
                            l === line
                              ? { ...l, quantity: stepQuantity(l, 1)! }
                              : l,
                          ),
                        )
                      }
                    >
                      +
                    </button>
                  </div>
                  <div className="fields">
                    {(["discount", "taxRate"] as const).map((field) => (
                      <label key={field}>
                        {field === "discount" ? "Line discount (₹)" : "Tax (%)"}
                        <input
                          inputMode="decimal"
                          placeholder="0"
                          value={line[field] ?? ""}
                          onChange={(e) =>
                            setLines(
                              lines.map((l) =>
                                l === line
                                  ? {
                                      ...l,
                                      [field]: e.target.value || undefined,
                                    }
                                  : l,
                              ),
                            )
                          }
                        />
                      </label>
                    ))}
                  </div>
                  {warning ? (
                    <p role="alert">{warning}</p>
                  ) : amounts ? (
                    <div className="row">
                      <small>Tax {price(decimal(amounts.tax))}</small>
                      <b>{price(decimal(amounts.total))}</b>
                    </div>
                  ) : (
                    <p role="alert">
                      Check the discount and tax rate (0–100%). Use up to two
                      decimal places.
                    </p>
                  )}
                </div>
              );
            })
          )}
          {!!lines.length && (
            <Checkout
              base={base}
              held={held}
              parked={() => {
                clear();
                notify("Bill parked. Resume it from Parked bills.");
              }}
              lines={lines}
              scanning={scanning}
              busy={setIssuing}
              issued={(invoice) => {
                clear();
                notify("");
                open(invoice);
                for (const key of [
                  "operations",
                  "collections",
                  "analytics",
                  "activity",
                ])
                  void cache.invalidateQueries({ queryKey: [key] });
                void cache.invalidateQueries({ queryKey: ["inventory"] });
                void cache.invalidateQueries({ queryKey: ["sales"] });
              }}
            />
          )}
        </section>
      </div>
    </div>
  );
}
