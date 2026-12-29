import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import type { Preset } from "./Starter";
import { preview, rupees } from "./preview";
import { Camera } from "./Barcode";
type Kind = "STANDARD" | "PACKAGED" | "LOOSE";
export type Category = { id: string; name: string };
export type Product = {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  kind?: Kind;
  packLabel?: string | null;
  mrp?: string | null;
  gstRate?: string | null;
  gstInclusive?: boolean;
  unit: string;
  category: Category;
  stock: string;
  minimum: string;
  purchasePrice?: string;
  sellingPrice: string;
};
export type Action = {
  mode:
    | "Add product"
    | "Edit"
    | "Adjust"
    | "History"
    | "Archive"
    | "New category"
    | "Rename category";
  product?: Product;
  preset?: Preset;
  category?: Category;
};
type Movement = {
  id: string;
  reason: string;
  actor: { name: string };
  delta: string;
  balance: string;
  createdAt: string;
};
function History({ path }: { path: string }) {
  const [page, go] = useState(1);
  const { data, error } = useQuery({
    queryKey: ["inventory", path, page],
    queryFn: () => api<Movement[]>(path + "/history?page=" + page),
    retry: false,
    gcTime: 0,
  });
  if (error) return <p role="alert">{error.message}</p>;
  if (!data) return <p>Loading history…</p>;
  return (
    <>
      {!data.length && <p>No more movements.</p>}
      {data.map((m) => (
        <div className="py-3 border-b border-gray-200" key={m.id}>
          <div className="row">
            <b>{m.reason}</b>
            <span>
              {m.delta.startsWith("-") ? "" : "+"}
              {m.delta} → {m.balance}
            </span>
          </div>
          <small>
            {m.actor.name} · {new Date(m.createdAt).toLocaleString("en-IN")}
          </small>
        </div>
      ))}
      <div className="row mt-3">
        <button disabled={page === 1} onClick={() => go(page - 1)}>
          Previous
        </button>
        <button disabled={data.length < 25} onClick={() => go(page + 1)}>
          Next
        </button>
      </div>
    </>
  );
}
export default function Editor({
  action,
  base,
  categories,
  close,
}: {
  action: Action;
  base: string;
  categories: Category[];
  close: () => void;
}) {
  const { mode, product: p, category } = action;
  const seed = action.preset;
  const [kind, setKind] = useState<Kind>(
    p?.kind ?? (seed ? (seed.packLabel ? "PACKAGED" : "LOOSE") : "STANDARD"),
  );
  const [price, setPrice] = useState(p?.sellingPrice ?? "");
  const [mrp, setMrp] = useState(p?.mrp ?? seed?.mrp ?? "");
  const [rate, setRate] = useState(p?.gstRate ?? seed?.gstRate ?? "");
  const [inclusive, setInclusive] = useState(p?.gstInclusive ?? true);
  const [barcode, setBarcode] = useState(p?.barcode ?? "");
  const totals = preview(price, rate, inclusive);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const cache = useQueryClient();
  const path = base + "/products" + (p ? "/" + p.id : "");
  const save = useMutation({
    mutationFn: async (data: Record<string, FormDataEntryValue>) => {
      if (mode.endsWith("category"))
        return api(
          base + "/categories" + (category ? "/" + category.id : ""),
          category ? "PATCH" : "POST",
          data,
        );
      if (mode === "Archive" || mode === "Adjust")
        return api(path + "/" + mode.toLowerCase(), "POST", data);
      return api(path, p ? "PATCH" : "POST", data);
    },
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: ["inventory"] });
      close();
    },
  });
  const quantity =
      kind === "PACKAGED" ? "[0-9]{1,12}" : "[0-9]{1,12}([.][0-9]{1,3})?",
    money = "[0-9]{1,12}([.][0-9]{1,2})?";
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        if (save.isPending) e.preventDefault();
      }}
      onClose={close}
      aria-label={mode}
    >
      <div className="row">
        <h2>
          {mode} {p && "· " + p.name}
        </h2>
        <button disabled={save.isPending} onClick={close}>
          Close
        </button>
      </div>
      {p && (
        <p>
          Stock · {p.stock} {p.unit}
        </p>
      )}
      {mode === "History" ? (
        <History path={path} />
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(Object.fromEntries(new FormData(e.currentTarget)));
          }}
        >
          {mode.endsWith("category") ? (
            <label>
              Category name
              <input
                name="name"
                required
                maxLength={100}
                defaultValue={category?.name}
              />
            </label>
          ) : mode === "Archive" ? (
            <p>
              Archive this product? Its history will remain available under
              Archived.
            </p>
          ) : mode === "Adjust" ? (
            <>
              <label>
                Quantity change · use − for a reduction
                <input
                  name="delta"
                  placeholder={kind === "PACKAGED" ? "-2" : "-2.5"}
                  required
                  pattern={"-?" + quantity}
                />
              </label>
              <label>
                Reason
                <input name="reason" required maxLength={100} />
              </label>
            </>
          ) : (
            <div className="fields">
              {!p && (
                <label>
                  Product type
                  <select
                    name="kind"
                    value={kind}
                    onChange={(e) => setKind(e.target.value as Kind)}
                  >
                    <option value="STANDARD">Standard</option>
                    <option value="PACKAGED">Packaged</option>
                    <option value="LOOSE">Loose</option>
                  </select>
                </label>
              )}
              {!p && kind === "PACKAGED" && (
                <label>
                  Pack size
                  <input
                    required
                    name="packLabel"
                    placeholder="e.g. 500 g"
                    maxLength={40}
                    defaultValue={seed?.packLabel}
                  />
                </label>
              )}
              {kind === "PACKAGED" && (
                <p className="col-span-full">
                  Count whole packs only. Use one SKU per size.
                </p>
              )}
              {kind === "LOOSE" && (
                <p className="col-span-full">
                  Enter stock and prices per kg or litre. For 250 g or 250 ml,
                  enter 0.250.
                </p>
              )}
              <label>
                Product name
                <input
                  required
                  name="name"
                  maxLength={100}
                  defaultValue={p?.name ?? seed?.name}
                />
              </label>
              <label>
                SKU
                <input
                  required
                  name="sku"
                  maxLength={100}
                  defaultValue={p?.sku ?? seed?.sku}
                />
              </label>
              <label>
                Barcode (optional)
                <input
                  name="barcode"
                  maxLength={100}
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.preventDefault();
                  }}
                />
              </label>
              <Camera onRead={setBarcode} />
              <label>
                Category · choose or create
                <input
                  required
                  name="category"
                  maxLength={100}
                  list="categories"
                  defaultValue={p?.category.name ?? seed?.category}
                />
                <datalist id="categories">
                  {categories.map((c) => (
                    <option key={c.id} value={c.name} />
                  ))}
                </datalist>
              </label>
              {!p && (
                <>
                  <label>
                    Unit
                    {kind === "LOOSE" ? (
                      <select
                        name="unit"
                        defaultValue={seed?.unit === "L" ? "L" : "kg"}
                      >
                        <option>kg</option>
                        <option>L</option>
                      </select>
                    ) : (
                      <input
                        key={kind}
                        readOnly={kind === "PACKAGED"}
                        defaultValue={kind === "PACKAGED" ? "pack" : ""}
                        required
                        name="unit"
                        maxLength={20}
                        placeholder="kg, L, piece"
                      />
                    )}
                  </label>
                  <label>
                    Opening stock
                    <input
                      required
                      name="stock"
                      inputMode="decimal"
                      pattern={quantity}
                      defaultValue="0"
                    />
                  </label>
                </>
              )}
              <label>
                Minimum stock
                <input
                  required
                  name="minimum"
                  inputMode="decimal"
                  pattern={quantity}
                  defaultValue={p?.minimum ?? "0"}
                />
              </label>
              <label>
                Purchase price (₹)
                <input
                  required
                  name="purchasePrice"
                  inputMode="decimal"
                  pattern={money}
                  defaultValue={p?.purchasePrice}
                />
              </label>
              <label>
                Selling price (₹)
                <input
                  required
                  name="sellingPrice"
                  inputMode="decimal"
                  pattern={money}
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                />
              </label>
              <label>
                MRP (₹, optional)
                <input
                  name="mrp"
                  inputMode="decimal"
                  pattern={money}
                  value={mrp}
                  onChange={(e) => setMrp(e.target.value)}
                />
              </label>
              <label>
                GST rate (%, optional)
                <input
                  name="gstRate"
                  inputMode="decimal"
                  pattern="(100([.]0{1,2})?|[0-9]{1,2}([.][0-9]{1,2})?)"
                  title="0 to 100 with up to two decimal places"
                  value={rate}
                  onChange={(e) => setRate(e.target.value)}
                />
              </label>
              <label>
                GST preview
                <select
                  name="gstInclusive"
                  value={String(inclusive)}
                  onChange={(e) => setInclusive(e.target.value === "true")}
                >
                  <option value="true">Included in selling price</option>
                  <option value="false">Added to selling price</option>
                </select>
              </label>
              <div
                className="col-span-full rounded-xl bg-slate-50 p-3"
                aria-live="polite"
              >
                {totals && (
                  <p>
                    Base {rupees(totals.base)} · GST {rupees(totals.tax)} ·
                    Total {rupees(totals.total)}
                  </p>
                )}
                {mrp &&
                  Number(totals?.total ?? preview(price, "0", true)?.total) >
                    Math.round(Number(mrp) * 100) && (
                    <b>Preview exceeds MRP.</b>
                  )}
                <p>
                  Preview only. Verify printed MRP and tax rate. Invoice taxes
                  are set at checkout.
                </p>
              </div>
            </div>
          )}
          {save.error && (
            <p role="alert">
              {save.error.message === "conflict"
                ? "SKU, barcode or category already exists."
                : save.error.message}
            </p>
          )}
          <button className="primary" disabled={save.isPending}>
            {save.isPending
              ? "Saving…"
              : mode === "Archive"
                ? "Confirm archive"
                : "Save changes"}
          </button>
        </form>
      )}
    </dialog>
  );
}
