// @vitest-environment jsdom
import { afterEach, it, expect, vi } from "vitest";
import { fireEvent, screen, render, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { api } from "../inventory/api";
import { Books } from "./Books";
vi.mock("../inventory/api", () => ({ api: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
function show(owner: boolean, closed = false) {
  vi.mocked(api).mockResolvedValue({
    owner,
    month: "2026-01",
    closed,
    changed: closed,
    history: [],
    report: {
      through: "2026-01-31",
      net: "10",
      cash: "10",
      ar: "0",
      ap: "0",
      statement: [["Net sales", "10.00"]],
      accounts: [
        {
          key: "CASH",
          name: "Cash",
          type: "Asset",
          opening: "0",
          closing: "10",
        },
        {
          key: "CAPITAL",
          name: "Capital",
          type: "Equity",
          opening: "0",
          closing: "-10",
        },
      ],
      manual: [],
      journal: [],
      warnings: [],
      trial: [["Totals", "", "10.00", "10.00"]],
    },
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Books id="shop" />
    </QueryClientProvider>,
  );
}
it("shows managers frozen reports and warns about late changes without posting controls", async () => {
  show(false, true);
  expect((await screen.findByRole("alert")).textContent).toContain("frozen");
  expect(screen.queryByText("Owner controls")).toBeNull();
  fireEvent.change(screen.getByRole("combobox", { name: "Statement" }), {
    target: { value: "Trial balance" },
  });
  expect(screen.getByText("Totals")).toBeTruthy();
});
it("blocks unbalanced input before owner submission", async () => {
  show(true);
  fireEvent.click(await screen.findByText("New journal"));
  for (const [n, v] of [
    [1, "CASH"],
    [2, "CAPITAL"],
  ])
    fireEvent.change(screen.getByRole("combobox", { name: "Account " + n }), {
      target: { value: v },
    });
  fireEvent.change(screen.getByLabelText("Amount 1 (₹)"), {
    target: { value: "1.01" },
  });
  const button = screen.getByText("Post journal") as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Amount 2 (₹)"), {
    target: { value: "1.01" },
  });
  expect(button.disabled).toBe(false);
  expect(api).toHaveBeenCalledTimes(1);
});
