import { it, expect } from "vitest";
import {
  D,
  ist,
  periodBounds,
  bucket,
  record,
  summarize,
  forecast,
} from "../src/metrics.js";
import { stockSignals } from "../src/signals.js";
it.each([
  ["1", ".5", "0", "0.50"],
  [".5", ".25", "0", "0.26"],
  ["1", ".75", ".25", "0.50"],
  ["1", "1", "1", "1.01"],
  ["1", "1", "0", "0.00"],
])(
  "reconciles %s sold, %s returned including %s damaged to ledger cost %s",
  (qty, returned, damaged, expected) => {
    const b = bucket();
    record(b, {
      quantity: new D(qty),
      returned: new D(returned),
      damaged: new D(damaged),
      cost: new D("1.01"),
      amount: new D(qty).times(2),
      discount: new D(0),
      tax: new D(0),
    });
    expect(summarize(b).cost).toBe(expected);
    expect(b.units.eq(new D(qty).minus(returned))).toBe(true);
  },
);
it("uses IST midnight, Monday and leap months", () => {
  expect(ist(new Date("2024-02-29T18:30Z"))).toBe("2024-03-01");
  expect(periodBounds("2024-02-29", "month").until.toISOString()).toBe(
    "2024-02-29T18:30:00.000Z",
  );
  expect(periodBounds("2024-03-03", "week").start.getUTCDate()).toBe(26);
});
it("excludes tax and rounds line costs once", () => {
  const b = bucket();
  expect(summarize(b).margin).toBeNull();
  record(b, {
    amount: new D(118),
    tax: new D(18),
    discount: new D(5),
    quantity: new D(".5"),
    cost: new D("10.01"),
  });
  expect(summarize(b)).toMatchObject({
    gross: "94.99",
    cost: "5.01",
    revenue: "100.00",
  });
});
it("distinguishes missing demand, missing lead and pending cover", () => {
  const calc = (age: number, sold: number, lead: number | null) =>
    forecast(new D(4), new D(sold), age, lead, new D(1), new D(2));
  expect(calc(30, 30, 4)).toMatchObject({
    covered: true,
    reorder: true,
    point: "5.000",
  });
  expect(calc(6, 30, 4).daily).toBeNull();
  expect(calc(30, 0, 4).remaining).toBeNull();
  expect(calc(30, 30, null).point).toBeNull();
});
it("separates idle inventory from estimated spoilage", () => {
  const product = { sku: "A", unit: "kg", purchasePrice: new D(4) };
  expect(
    stockSignals(
      [
        {
          ...product,
          name: "Tea",
          createdAt: new Date(0),
          minimum: new D(1),
          stock: new D(5),
          saleItems: [],
          purchases: [],
        },
      ],
      [{ product, delta: new D(-2), balance: new D(5), reason: "expired" }],
      [],
      new Date(),
      30,
    ),
  ).toMatchObject({ damage: "8.00", tied: "20.00" });
});

it("agrees across totals, product, category and time buckets after a partial return", () => {
  const totals = bucket(),
    product = bucket(),
    category = bucket(),
    date = bucket();
  const line = {
    quantity: new D(4),
    amount: new D("118.00"),
    tax: new D(18),
    cost: new D(10),
    discount: new D(4),
  };
  record(totals, { ...line, returned: new D(1) }, product, category, date);
  record(totals, { ...line, returned: new D(0) }, product, category, date);
  for (const group of [totals, product, category, date]) {
    expect(summarize(group)).toMatchObject({
      revenue: "175.00",
      discount: "7.00",
      cost: "70.00",
      gross: "105.00",
    });
    expect(group.units.toString()).toBe("7");
  }
});
