import { it, expect } from "vitest";
import { balances } from "../src/statements.js";
import type { Event } from "../src/ledger.js";
const start: Event = {
  id: "j1",
  date: "2026-03-01",
  memo: "Funding",
  kind: "OPENING",
  lines: [
    { account: "CASH", value: "9007199254740993.01" },
    { account: "CAPITAL", value: "-9007199254740993.01" },
  ],
};
it("retains exact balances beyond safe integers and excludes prior activity from monthly flows", () => {
  const result = balances(
    [
      start,
      {
        ...start,
        id: "j2",
        date: "2026-04-02",
        kind: "DRAWINGS",
        lines: [
          { account: "CASH", value: "-1.02" },
          { account: "DRAWINGS", value: "1.02" },
        ],
      },
    ],
    "2026-04",
  );
  expect(result.cash).toBe("9007199254740991.99");
  expect(result.cashflow).toContainEqual(["Financing", "-1.02"]);
  expect(result.net).toBe("0.00");
  expect(result.journal).toHaveLength(2);
  expect(result.trial.at(-1)?.slice(2)).toEqual([
    "9007199254740993.01",
    "9007199254740993.01",
  ]);
});
it("rejects an unbalanced source instead of hiding the difference", () => {
  expect(() =>
    balances([{ ...start, lines: start.lines.slice(0, 1) }], "2026-03"),
  ).toThrow("Unbalanced journal");
});
it("reports event-date tax reversal without reopening prior sales", () => {
  const result = balances(
    [
      {
        ...start,
        kind: "Sale",
        lines: [
          { account: "AR", value: "105" },
          { account: "TAX", value: "-5" },
          { account: "SALES", value: "-100" },
        ],
      },
      {
        ...start,
        id: "cancel",
        date: "2026-04-10",
        kind: "Cancellation",
        lines: [
          { account: "AR", value: "-105" },
          { account: "TAX", value: "5" },
          { account: "SALES", value: "100" },
        ],
      },
    ],
    "2026-04",
  );
  expect(result.net).toBe("-100.00");
  expect(result.ar).toBe("0.00");
  expect(result.balance).toContainEqual(["Tax payable", "0.00"]);
  expect(result.ratios).toContainEqual(["Current ratio", "—"]);
});
