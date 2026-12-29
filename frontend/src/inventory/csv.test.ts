import { it, expect } from "vitest";
import { parseProducts, productsCsv } from "./csv";
const row = {
  name: 'Rice, "premium"',
  sku: "A1",
  category: "Food",
  barcode: "00056",
  unit: "kg",
  purchasePrice: "10.00",
  sellingPrice: "12.25",
  stock: "3",
  minimum: "2",
};
it("preserves quoted names, leading zeros and price strings", () => {
  expect(parseProducts(productsCsv([row]))).toEqual([row]);
});
it("rejects duplicate SKUs and malformed CSV", () => {
  expect(() =>
    parseProducts(productsCsv([row, { ...row, sku: "a1" }])),
  ).toThrow(/duplicate SKU/);
  expect(() => parseProducts("bad,header")).toThrow();
});
it("escapes spreadsheet formulas", () =>
  expect(productsCsv([{ ...row, name: "=2+3" }])).toContain("'=2+3"));
