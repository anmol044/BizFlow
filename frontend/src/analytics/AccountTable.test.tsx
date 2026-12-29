// @vitest-environment jsdom
import { it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { AccountTable, statementCsv, inr } from "./AccountTable";
const sheet = {
  title: "Journal",
  headers: ["Reference", "Amount"],
  currency: [1],
  rows: Array.from({ length: 26 }, (_, i) => ["Ref " + i, "123456.78"]),
};
it("paginates the displayed journal and includes every row in CSV", () => {
  render(<AccountTable sheet={sheet} month="2026-12" />);
  expect(screen.queryByText("Ref 25")).toBeNull();
  fireEvent.click(screen.getByText("Next"));
  expect(screen.getByText("Ref 25")).toBeTruthy();
  expect(screen.getByText("₹1,23,456.78")).toBeTruthy();
  expect(statementCsv(sheet)).toContain("Ref 0");
  expect(statementCsv(sheet)).toContain("Ref 25");
});
it("escapes spreadsheet formula text and preserves negative decimals", () => {
  const csv = statementCsv({ ...sheet, rows: [["=1+1", "-0.01"]] });
  expect(csv).toContain('"\'=1+1","-0.01"');
  expect(inr("-0.01")).toBe("−₹0.01");
});
