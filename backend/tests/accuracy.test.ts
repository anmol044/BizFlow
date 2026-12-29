import { it, expect } from "vitest";
import { amounts } from "../src/billing.js";
import { calculate, decimal } from "../../frontend/src/sales/draft.js";
it("matches draft and server amounts across paise boundaries", () => {
  for (const [price, qty, discount, rate, total] of [
    ["0.01", "0.5", "0", "50", "0.02"],
    ["19.99", "0.125", "0.01", "18", "2.94"],
    ["120", "1", "120", "18", "0.00"],
    ["100000000000000.99", "2", "0.01", "0", "200000000000001.97"],
  ]) {
    const line = calculate({
      product: {
        id: "tea",
        name: "Tea",
        sku: "T",
        unit: "kg",
        stock: "10",
        sellingPrice: price,
      },
      quantity: qty,
      discount,
      taxRate: rate,
    });
    expect(decimal(line!.total)).toBe(total);
    expect(amounts(price, qty, discount, rate)).toEqual({
      amount: total,
      tax: decimal(line!.tax),
    });
  }
});
it("rejects excess discounts", () => {
  expect(() => amounts("1", "1", "1.01", "0")).toThrow("DISCOUNT_EXCEEDS_LINE");
});

import { allocateFreight } from "../src/purchases.js";
it("conserves freight to the paise with deterministic ties", () => {
  expect(allocateFreight(["1", "1", "1"], "0.02")).toEqual([
    "0.01",
    "0.01",
    "0.00",
  ]);
  expect(allocateFreight(["1", "3", "0"], "0.03")).toEqual([
    "0.01",
    "0.02",
    "0.00",
  ]);
  expect(() => allocateFreight(["0"], "1")).toThrow();
});

import { D, returnedAmounts } from "../src/metrics.js";
it("rounds the cumulative gross credit once and reconciles tax", () => {
  const line = {
    quantity: new D(3),
    amount: new D("20.99"),
    tax: new D(1),
    discount: new D("0.01"),
  };
  expect(
    [1, 2, 3].map((n) => returnedAmounts(line, new D(n)).amount.toFixed(2)),
  ).toEqual(["7.00", "13.99", "20.99"]);
  expect(returnedAmounts(line, new D(3)).tax.toFixed(2)).toBe("1.00");
});
