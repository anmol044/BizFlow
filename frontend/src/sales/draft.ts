import type { Product } from "../inventory/Editor";
export type Item = Pick<
  Product,
  | "id"
  | "name"
  | "unit"
  | "sku"
  | "stock"
  | "sellingPrice"
  | "kind"
  | "packLabel"
>;
export type Line = {
  product: Item;
  quantity: string;
  discount?: string;
  taxRate?: string;
};
function milli(value: string) {
  if (!/^\d{1,12}(?:\.\d{1,3})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, "0"));
}
export function issue({ product, quantity }: Line) {
  const requested = milli(quantity),
    available = milli(product.stock);
  if (requested === null || requested === 0n)
    return "Enter a positive quantity with up to three decimal places.";
  if (product.kind === "PACKAGED" && requested % 1000n !== 0n)
    return "Enter a whole number of packs.";
  if (available === null || requested > available)
    return "Quantity exceeds available stock.";
}
export function add(lines: Line[], product: Item): Line[] {
  const available = milli(product.stock);
  if (
    lines.length >= 50 ||
    !available ||
    lines.some((line) => line.product.id === product.id)
  )
    return lines;
  const { id, name, unit, sku, stock, sellingPrice } = product;
  return [
    ...lines,
    {
      product: {
        id,
        name,
        unit,
        sku,
        stock,
        sellingPrice,
        kind: product.kind,
        packLabel: product.packLabel,
      },
      quantity: available < 1000n ? stock : "1",
    },
  ];
}
export function price(value: string) {
  const [whole, fraction = ""] = value.split(".");
  return (
    "₹" + BigInt(whole).toLocaleString("en-IN") + "." + fraction.padEnd(2, "0")
  );
}

export function paise(value: string) {
  if (!/^\d{1,28}(\.\d{1,2})?$/.test(value)) return null;
  const [whole, part = ""] = value.split(".");
  return BigInt(whole) * 100n + BigInt(part.padEnd(2, "0"));
}
export const decimal = (n: bigint) =>
  String(n / 100n) + "." + String(n % 100n).padStart(2, "0");
export function calculate(line: Line) {
  const qty = milli(line.quantity),
    discount = paise(line.discount ?? "0"),
    rate = paise(line.taxRate ?? "0");
  if (
    issue(line) ||
    !qty ||
    discount === null ||
    rate === null ||
    rate > 10000n
  )
    return null;
  const gross = (paise(line.product.sellingPrice)! * qty + 500n) / 1000n;
  if (discount > gross) return null;
  const tax = ((gross - discount) * rate + 5000n) / 10000n;
  return { gross, discount, tax, total: gross - discount + tax };
}

export function scanItem(lines: Line[], product: Item) {
  const current = lines.find((line) => line.product.id === product.id);
  if (!current) {
    const updated = add(lines, product);
    if (updated === lines)
      throw Error(
        lines.length >= 50
          ? "Limit of 50 products reached."
          : "This item is out of stock.",
      );
    return updated;
  }
  if (current.product.sellingPrice !== product.sellingPrice)
    throw Error("Price changed. Remove this item and add it again.");
  const qty = milli(current.quantity);
  if (!qty) throw Error("Correct the quantity before scanning again.");
  const next = {
    ...current,
    product: { ...current.product, stock: product.stock },
    quantity:
      String(qty / 1000n + 1n) +
      (qty % 1000n ? "." + String(qty % 1000n).padStart(3, "0") : ""),
  };
  const problem = issue(next);
  if (problem) throw Error(problem);
  return lines.map((line) => (line === current ? next : line));
}
export function toInput(lines: Line[]) {
  return lines.map((l) => ({
    productId: l.product.id,
    price: l.product.sellingPrice,
    quantity: l.quantity,
    discount: l.discount ?? "0",
    taxRate: l.taxRate ?? "0",
  }));
}

export function stepQuantity(line: Line, direction: 1 | -1) {
  const qty = milli(line.quantity);
  if (qty === null) return;
  const next = qty + BigInt(direction) * 1000n;
  if (next <= 0n) return;
  const quantity =
    String(next / 1000n) +
    (next % 1000n ? "." + String(next % 1000n).padStart(3, "0") : "");
  if (direction === 1 && issue({ ...line, quantity })) return;
  return quantity;
}
