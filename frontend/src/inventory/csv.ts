import Papa from "papaparse";
export const columns = [
  "name",
  "sku",
  "barcode",
  "category",
  "unit",
  "purchasePrice",
  "sellingPrice",
  "stock",
  "minimum",
] as const;
export type CsvRow = Record<(typeof columns)[number], string>;
export const retail = [
  "kind",
  "packLabel",
  "mrp",
  "gstRate",
  "gstInclusive",
] as const;
export type InventoryRow = CsvRow &
  Partial<Record<(typeof retail)[number], string>>;
export function parseProducts(source: string): InventoryRow[] {
  const result = Papa.parse<string[]>(source, {
    delimiter: ",",
    skipEmptyLines: "greedy",
  });
  const [header, ...rows] = result.data;
  const keys =
    header?.length === columns.length ? columns : [...columns, ...retail];
  if (
    result.errors.length ||
    !header ||
    header.length !== keys.length ||
    !keys.every((k) => header.includes(k))
  )
    throw Error("Use the template headers and valid CSV quoting.");
  if (rows.length < 1 || rows.length > 25)
    throw Error("Import 1–25 products at a time.");
  const skus = new Set<string>();
  return rows.map((values, index) => {
    if (values.length !== keys.length)
      throw Error("Check column count on row " + (index + 2));
    const row = Object.fromEntries(
      keys.map((key) => [key, values[header.indexOf(key)].trim()]),
    ) as InventoryRow;
    if (keys !== columns) {
      row.kind ||= "STANDARD";
      row.gstInclusive ||= "true";
    }
    const sku = row.sku.toUpperCase();
    if (!sku || skus.has(sku))
      throw Error("Missing or duplicate SKU on row " + (index + 2));
    skus.add(sku);
    return row;
  });
}
export function productsCsv(rows: InventoryRow[]) {
  const keys =
    !rows.length || rows.some((r) => retail.some((k) => k in r))
      ? [...columns, ...retail]
      : columns;
  return Papa.unparse(
    {
      fields: [...keys],
      data: rows.map((row) => keys.map((k) => row[k] ?? "")),
    },
    { escapeFormulae: true, quotes: true },
  );
}
export function download(rows: InventoryRow[]) {
  const url = URL.createObjectURL(
    new Blob(["\uFEFF", productsCsv(rows)], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = rows.length ? "inventory.csv" : "product-template.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
