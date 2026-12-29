import Starter from "./Starter";
import { BarcodeLookup } from "./Barcode";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import Editor, { type Category, type Product, type Action } from "./Editor";
import { download, type InventoryRow } from "./csv";
import { useMutation } from "@tanstack/react-query";
type Result = {
  total: number;
  items: Product[];
  manageable: boolean;
  lowCount: number;
  outCount: number;
};
const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});
export default function Products({
  id,
  categories,
  children,
}: {
  id: string;
  categories: Category[];
  children: React.ReactNode;
}) {
  const [lookupOpen, showLookup] = useState(false);
  const [barcode, scan] = useState("");
  const [q, search] = useState(""),
    [categoryId, filter] = useState(""),
    [page, go] = useState(1);
  const [status, setStatus] = useState("active"),
    [action, edit] = useState<Action>();
  const base = "/businesses/" + id + "/inventory";
  const exporter = useMutation({
    mutationFn: async () => {
      const rows: InventoryRow[] = [];
      for (let index = 1; ; index++) {
        const result = await api<Result>(base + "/products?page=" + index);
        if (!result.manageable) throw Error("Permission changed");
        for (const p of result.items)
          rows.push({
            name: p.name,
            sku: p.sku,
            barcode: p.barcode ?? "",
            unit: p.unit,
            category: p.category.name,
            purchasePrice: p.purchasePrice!,
            sellingPrice: p.sellingPrice,
            stock: p.stock,
            minimum: p.minimum,
            kind: p.kind ?? "STANDARD",
            packLabel: p.packLabel ?? "",
            mrp: p.mrp ?? "",
            gstRate: p.gstRate ?? "",
            gstInclusive: String(p.gstInclusive ?? true),
          });
        if (rows.length >= result.total || !result.items.length) break;
      }
      if (!rows.length) throw Error("No active products to export.");
      download(rows);
    },
  });
  const params = new URLSearchParams({ page: String(page), q, status });
  if (barcode) params.set("barcode", barcode);
  if (categoryId) params.set("categoryId", categoryId);
  const { data, error, refetch } = useQuery({
    queryKey: ["inventory", id, "products", params.toString()],
    queryFn: () =>
      api<Result>("/businesses/" + id + "/inventory/products?" + params),
    retry: false,
    gcTime: 0,
  });
  return (
    <>
      <section>
        {data?.manageable && action && (
          <Editor
            action={action}
            base={base}
            categories={categories}
            close={() => edit(undefined)}
          />
        )}
        <div className="row">
          <h2>Products {data && "· " + data.total}</h2>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => refetch()}>Refresh</button>
            {data?.manageable && (
              <>
                <button
                  disabled={exporter.isPending}
                  onClick={() => exporter.mutate()}
                >
                  Export active CSV
                </button>
                <button
                  className="primary"
                  onClick={() => edit({ mode: "Add product" })}
                >
                  + Add product
                </button>
              </>
            )}
          </div>
        </div>
        {data?.manageable && (
          <Starter choose={(preset) => edit({ mode: "Add product", preset })} />
        )}
        <details
          className="my-3"
          onToggle={(e) => showLookup(e.currentTarget.open)}
        >
          <summary className="font-semibold">Scan or enter barcode</summary>
          {lookupOpen && !action && (
            <BarcodeLookup
              find={(code) => {
                scan(code);
                search("");
                filter("");
                go(1);
                setStatus("active");
              }}
            />
          )}
        </details>
        {barcode && (
          <button className="break-all" onClick={() => scan("")}>
            Clear barcode · {barcode}
          </button>
        )}
        {exporter.error && <p role="alert">{exporter.error.message}</p>}
        <div className="flex gap-2 flex-wrap my-4">
          {[
            ["active", "Active"],
            ["low", "Low stock · " + (data?.lowCount ?? "…")],
            ["out", "Out of stock · " + (data?.outCount ?? "…")],
            ["archived", "Archived"],
          ].map(([key, text]) => (
            <button
              key={key}
              aria-pressed={status === key}
              onClick={() => {
                scan("");
                setStatus(key);
                go(1);
              }}
            >
              {text}
            </button>
          ))}
        </div>
        <form
          className="fields mb-4"
          onSubmit={(e) => {
            e.preventDefault();
            scan("");
            search(String(new FormData(e.currentTarget).get("q")));
            go(1);
          }}
        >
          <input
            key={barcode}
            name="q"
            type="search"
            aria-label="Search products"
            placeholder="Name, SKU or barcode"
            maxLength={100}
            onChange={(e) => {
              if (!e.target.value) {
                search("");
                go(1);
              }
            }}
          />
          <select
            aria-label="Category"
            value={categoryId}
            onChange={(e) => {
              scan("");
              filter(e.target.value);
              go(1);
            }}
          >
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <button className="primary">Search</button>
        </form>
        {error ? (
          <p role="alert">{error.message}</p>
        ) : !data ? (
          <p role="status">Loading products…</p>
        ) : !data.items.length ? (
          <p role="status">
            {barcode
              ? "No matching barcode."
              : q || categoryId
                ? "No matching products."
                : "No products yet."}
          </p>
        ) : (
          <div
            className="overflow-auto inventory-scroll"
            tabIndex={0}
            role="region"
            aria-label="Product list"
          >
            <p className="scroll-note">Scroll sideways for more columns →</p>
            <table>
              <thead>
                <tr>
                  {[
                    "Product",
                    "Category",
                    "Stock",
                    "Minimum",
                    "Selling",
                    ...(data.manageable ? ["Purchase", "Actions"] : []),
                  ].map((label) => (
                    <th scope="col" key={label}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.items.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <b>{p.name}</b>
                      {p.kind === "PACKAGED" && <div>Pack · {p.packLabel}</div>}
                      {p.kind === "LOOSE" && <div>Loose · per {p.unit}</div>}
                      <br />
                      <small>
                        {p.sku} {p.barcode && "· " + p.barcode}
                      </small>
                    </td>
                    <td>{p.category.name}</td>
                    <td>
                      <span
                        className={
                          p.stock === "0"
                            ? "Credit"
                            : Number(p.stock) <= Number(p.minimum)
                              ? "Pending"
                              : "Paid"
                        }
                      >
                        {p.stock} {p.unit}
                      </span>
                    </td>
                    <td>{p.minimum}</td>
                    <td>
                      {inr.format(Number(p.sellingPrice))}
                      {p.mrp && (
                        <div>
                          <small>MRP {inr.format(Number(p.mrp))}</small>
                        </div>
                      )}
                      {p.gstRate && (
                        <small>
                          GST {p.gstRate}% {p.gstInclusive ? "incl." : "excl."}{" "}
                          (preview)
                        </small>
                      )}
                    </td>
                    {data.manageable && (
                      <>
                        <td>{inr.format(Number(p.purchasePrice))}</td>
                        <td>
                          <div className="flex gap-1">
                            {(
                              ["History", "Edit", "Adjust", "Archive"] as const
                            ).map((mode) =>
                              mode !== "History" &&
                              status === "archived" ? null : (
                                <button
                                  key={mode}
                                  disabled={
                                    mode === "Archive" && p.stock !== "0"
                                  }
                                  onClick={() => edit({ mode, product: p })}
                                >
                                  {mode}
                                </button>
                              ),
                            )}
                          </div>
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && (page > 1 || data.total > 25) && (
          <div className="row mt-3">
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
      {data?.manageable && (
        <>
          <section>
            <div className="row">
              <h2>Categories</h2>
              <button onClick={() => edit({ mode: "New category" })}>
                + New category
              </button>
            </div>
            <div className="flex gap-2 flex-wrap">
              {categories.map((category) => (
                <button
                  key={category.id}
                  onClick={() => edit({ mode: "Rename category", category })}
                >
                  {category.name} · Rename
                </button>
              ))}
            </div>
          </section>
          {children}
        </>
      )}
    </>
  );
}
