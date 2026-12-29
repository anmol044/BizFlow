import { Settlement } from "./AfterSale";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../inventory/api";
import { price, add, issue, type Item as Product, type Line } from "./draft";
import type { Invoice } from "./History";

type Item = { productId?: string } & Pick<
  Invoice["items"][number],
  "name" | "sku" | "unit" | "quantity"
>;
type Entry = { good: string; damaged: string };
function units(value: string) {
  if (!value) return 0n;
  if (!/^\d{1,12}(\.\d{1,3})?$/.test(value)) return null;
  const [whole, part = ""] = value.split(".");
  return BigInt(whole) * 1000n + BigInt(part.padEnd(3, "0"));
}
export function validateSelection(item: Item, entry: Entry) {
  const good = units(entry.good),
    damaged = units(entry.damaged);
  if (good === null || damaged === null)
    return "Use non-negative quantities with up to three decimal places.";
  if (good + damaged > units(item.quantity)!)
    return "Combined quantity exceeds the available quantity.";
  return good + damaged > 0n ? "" : null;
}
export function ReturnDraft({
  items,
  base,
  path,
}: {
  items: Item[];
  base: string;
  path: string;
}) {
  const [method, pay] = useState("CASH");
  const [lines, update] = useState<Line[]>([]);
  const blank = () => items.map(() => ({ good: "", damaged: "" }));
  const [entries, set] = useState(blank);
  const [reason, explain] = useState("");
  const [intent, choose] = useState("Return");
  const [review, show] = useState(false);
  const exchange = intent === "Exchange";
  const ready = !exchange || (lines.length > 0 && !lines.some(issue));
  const issues = items.map((item, i) => validateSelection(item, entries[i]));
  const selected = items.flatMap((item, i) =>
    issues[i] === "" ? [{ ...item, ...entries[i] }] : [],
  );
  return (
    <details className="return-draft mt-5">
      <summary>Return or exchange</summary>
      {review ? (
        <div className="payment-summary">
          <h3>{intent} review</h3>
          {selected.map((row) => (
            <p key={row.sku}>
              {row.name} · {row.sku} · Good {row.good || "0"} {row.unit} ·
              Damaged {row.damaged || "0"} {row.unit}
            </p>
          ))}
          {exchange && (
            <>
              <h4>Replacement products</h4>
              {lines.map(({ product, quantity }) => (
                <p key={product.id}>
                  {product.name} · {product.sku} · {quantity} {product.unit} ×{" "}
                  {price(product.sellingPrice)}
                </p>
              ))}
            </>
          )}
          <p>Reason · {reason}</p>
          <Settlement
            path={path + "/returns"}
            input={{
              reason,
              method,
              items: selected.map((r) => ({
                productId: r.productId,
                good: r.good || "0",
                damaged: r.damaged || "0",
              })),
              replacements: exchange
                ? lines.map((l) => ({
                    productId: l.product.id,
                    quantity: l.quantity,
                    price: l.product.sellingPrice,
                    taxRate: l.taxRate || "0",
                    discount: l.discount || "0",
                  }))
                : [],
            }}
            edit={() => show(false)}
          />{" "}
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (
              ready &&
              selected.length &&
              !issues.some(Boolean) &&
              reason.trim()
            )
              show(true);
          }}
        >
          <p>
            Enter remaining quantities by condition. Only good items return to
            stock.
          </p>
          <label>
            Requested action
            <select value={intent} onChange={(e) => choose(e.target.value)}>
              <option>Return</option>
              <option>Exchange</option>
            </select>
          </label>
          <div className="row">
            <button
              type="button"
              onClick={() =>
                set(items.map((i) => ({ good: i.quantity, damaged: "" })))
              }
            >
              Select all as good
            </button>
            <button type="button" onClick={() => set(blank())}>
              Clear quantities
            </button>
          </div>
          {items.map((item, i) => (
            <fieldset key={item.sku} className="entry">
              <legend>
                {item.name} · {item.sku} · {item.quantity} {item.unit}
              </legend>
              <div className="payment-fields">
                {(["good", "damaged"] as const).map((k) => (
                  <label key={k}>
                    {k === "good" ? "Good" : "Damaged"} ({item.unit})
                    <input
                      inputMode="decimal"
                      aria-invalid={!!issues[i]}
                      value={entries[i][k]}
                      onChange={(e) =>
                        set(
                          entries.map((v, j) =>
                            i === j ? { ...v, [k]: e.target.value } : v,
                          ),
                        )
                      }
                    />
                  </label>
                ))}
              </div>
              {issues[i] && <p role="alert">{issues[i]}</p>}
            </fieldset>
          ))}
          {exchange && (
            <Replacements base={base} lines={lines} update={update} />
          )}
          <label>
            Settlement method
            <select value={method} onChange={(e) => pay(e.target.value)}>
              <option>CASH</option>
              <option>UPI</option>
              <option>CARD</option>
            </select>
          </label>
          <label>
            Return reason
            <input
              required
              maxLength={200}
              value={reason}
              onChange={(e) => explain(e.target.value)}
            />
          </label>
          <button
            className="primary"
            disabled={
              !ready ||
              !selected.length ||
              issues.some(Boolean) ||
              !reason.trim()
            }
          >
            Review draft
          </button>
        </form>
      )}
    </details>
  );
}

function Replacements({
  base,
  lines,
  update,
}: {
  base: string;
  lines: Line[];
  update: (lines: Line[]) => void;
}) {
  const [q, search] = useState("");
  const path =
    base.slice(0, -9) +
    "/inventory/products?" +
    new URLSearchParams({ q, page: "1" });
  const { data, error, isFetching } = useQuery({
    queryKey: ["inventory", path],
    queryFn: () => api<{ items: Product[]; total: number }>(path),
    enabled: !!q.trim(),
    retry: false,
    gcTime: 0,
  });
  return (
    <fieldset>
      <legend>Replacement products</legend>
      <label>
        Find replacement by name or SKU
        <input
          value={q}
          maxLength={80}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      {isFetching && <p role="status">Searching…</p>}
      {error && <p role="alert">{error.message}</p>}
      {data && !data.items.length && <p>No matches.</p>}
      {data && data.total > data.items.length && (
        <p>Showing the first matches. Narrow your search for more.</p>
      )}
      {data?.items.map((p) => (
        <button
          key={p.id}
          type="button"
          disabled={add(lines, p) === lines}
          onClick={() => {
            update(add(lines, p));
            search("");
          }}
        >
          Add {p.name} · {p.sku} · Available {p.stock} {p.unit}
        </button>
      ))}
      {lines.map((line, i) => (
        <div key={line.product.id} className="entry">
          <label>
            Replacement quantity · {line.product.name} ({line.product.unit}) ·{" "}
            {price(line.product.sellingPrice)}
            <input
              inputMode="decimal"
              value={line.quantity}
              onChange={(e) =>
                update(
                  lines.map((l, j) =>
                    j === i ? { ...l, quantity: e.target.value } : l,
                  ),
                )
              }
            />
          </label>
          <div className="payment-fields">
            {(["discount", "taxRate"] as const).map((k) => (
              <label key={k}>
                {k === "discount" ? "Discount (₹)" : "Tax (%)"}
                <input
                  inputMode="decimal"
                  value={line[k] ?? ""}
                  placeholder="0"
                  onChange={(e) =>
                    update(
                      lines.map((l, j) =>
                        i === j ? { ...l, [k]: e.target.value } : l,
                      ),
                    )
                  }
                />
              </label>
            ))}
          </div>
          {issue(line) && <p role="alert">{issue(line)}</p>}
          <button
            type="button"
            onClick={() => update(lines.filter((l) => l !== line))}
          >
            Remove {line.product.sku}
          </button>
        </div>
      ))}
    </fieldset>
  );
}
