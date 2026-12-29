import { it, expect } from "vitest";
import { counted } from "./count";
it("counts notes, coins and remaining paise exactly", () => {
  expect(counted({ 500: "2", 2: "3", 1: "1" }, "5")).toBe("1007.05");
  expect(counted({}, "")).toBe("0.00");
});
it("rejects fractional notes and invalid paise", () => {
  expect(counted({ 10: "0.1" }, "")).toBeNull();
  expect(counted({ 5: "-1" }, "")).toBeNull();
  expect(counted({}, "100")).toBeNull();
});
