import { useState } from "react";
import { PACKAGED_CATALOG, LOOSE_PRESETS } from "./catalog";
export type Preset = {
  name: string;
  category: string;
  gstRate: string;
  unit: string;
  packLabel?: string;
  mrp?: string;
  sku: string;
};
const packs = PACKAGED_CATALOG.map((item, index) => {
  const name = item.name.toLowerCase().startsWith(item.brand.toLowerCase())
    ? item.name
    : item.brand + " " + item.name;
  return {
    name,
    category: item.category,
    choices: item.variants.map((v, i) => ({
      name: name + " · " + v.packLabel,
      category: item.category,
      gstRate: item.defaultGstRatePct,
      unit: "pack",
      packLabel: v.packLabel,
      mrp: v.referenceMrp,
      sku: "PK-" + String(index + 1).padStart(3, "0") + "-" + (i + 1),
    })),
  };
});
const loose = LOOSE_PRESETS.map((item, index) => ({
  name: item.name,
  category: item.category,
  choices: [
    {
      name: item.name,
      category: item.category,
      gstRate: item.defaultGstRatePct,
      unit: item.defaultUnit,
      sku: "LS-" + String(index + 1).padStart(3, "0"),
    },
  ],
}));
const groups: { name: string; category: string; choices: Preset[] }[] = [
  ...packs,
  ...loose,
];
export default function Starter({
  choose,
}: {
  choose: (preset: Preset) => void;
}) {
  const [q, setQ] = useState(""),
    [category, setCategory] = useState("");
  const matches = groups.filter(
    (item) =>
      (!category || category === item.category) &&
      (item.name + " " + item.category)
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  return (
    <details className="starter my-4">
      <summary className="font-semibold">
        Starter catalog · {groups.length} products
      </summary>
      <p className="my-2">
        {packs.length} packaged products ·{" "}
        {packs.reduce((n, p) => n + p.choices.length, 0)} variants ·{" "}
        {loose.length} loose items
      </p>
      <p>
        Choose a size to add one SKU. Verify example MRPs and GST rates before
        saving.
      </p>
      <div className="fields my-3">
        <label>
          Find a starter product
          <input
            type="search"
            placeholder="Search by brand or product"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <label>
          Catalog category
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">All categories</option>
            {[...new Set(groups.map((g) => g.category))].sort().map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="max-h-72 overflow-auto" key={category + q}>
        {!matches.length && (
          <p role="status">No matching starter products. Try Add product.</p>
        )}
        {matches.map((item) => (
          <div
            className="row border-t border-gray-200 py-3"
            key={item.choices[0].sku}
          >
            <div>
              <b>{item.name}</b>
              <br />
              <small>{item.category}</small>
            </div>
            <div className="flex flex-wrap gap-2">
              {item.choices.map((p) => (
                <button
                  key={p.sku}
                  aria-label={"Add " + p.name}
                  onClick={() => choose(p)}
                >
                  {p.packLabel ?? "Per " + p.unit}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </details>
  );
}
