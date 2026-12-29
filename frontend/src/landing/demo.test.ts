import { it, expect } from "vitest";
import { hoursSaved, initial, simulate, summary } from "./demo";
it("separates cash, UPI and credit and reverses only the latest sale", () => {
  let s = initial();
  for (const index of [0, 1, 2]) {
    s = simulate(s, { type: "method", index });
    s = simulate(s, { type: "pay" });
    s = simulate(s, { type: "pay" });
  }
  expect(summary(s)).toMatchObject({
    stock: [5, 6, 6],
    amounts: [1459, 1059, 209],
    sales: 1477,
    profit: 363,
  });
  s = simulate(simulate(s, { type: "expense" }), { type: "refund" });
  expect(summary(s)).toMatchObject({
    stock: [6, 8, 7],
    amounts: [1409, 1059, 0],
    sales: 1268,
    profit: 262,
  });
});
it("stops at stock limits and prevents an empty bill", () => {
  let s = initial();
  for (let i = 0; i < 15; i++)
    s = simulate(s, { type: "change", index: 0, delta: 1 });
  expect(s.cart[0]).toBe(8);
  for (let i = 0; i < 12; i++)
    s = simulate(simulate(s, { type: "pay" }), { type: "pay" });
  expect(summary(s).stock).toEqual([0, 0, 0]);
  expect(simulate(s, { type: "pay" })).toBe(s);
});
it("locks the demo until reset and caps expenses at available cash", () => {
  let s = initial();
  for (let i = 0; i < 30; i++) s = simulate(s, { type: "expense" });
  expect(summary(s).amounts[0]).toBe(0);
  s = simulate(s, { type: "close" });
  for (const type of ["pay", "refund", "expense"] as const)
    expect(simulate(s, { type })).toBe(s);
  expect(simulate(s, { type: "reset" })).toEqual(initial());
});
it("converts seconds to monthly hours", () => {
  expect(hoursSaved([60, 30, 26])).toBe("13.0");
  expect(hoursSaved([60, 0, 26])).toBe("0.0");
});
