// @vitest-environment jsdom
import { it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Financial, { money } from "./Financial";
import { api } from "../inventory/api";
vi.mock("../inventory/api", () => ({ api: vi.fn() }));
it("presents financial evidence with a review link", async () => {
  vi.mocked(api).mockResolvedValue({
    from: "2026-12-01",
    through: "2026-12-19",
    generatedAt: "2026-12-19T12:00Z",
    summary: { discount: "5.00" },
    loss: "0.00",
    damage: "0.00",
    tied: "0.00",
    overdue: "20.00",
    forecasts: [],
    notes: [
      {
        reason: "Overdue credit",
        priority: "High",
        evidence: "₹20.00 past due",
        path: "/customers",
        action: "Review invoices",
      },
    ],
  });
  const client = new QueryClient();
  const view = render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <Financial base="/shop" page="insights" days="30" />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  expect(
    (await screen.findByRole("link", { name: /Review invoices/ })).getAttribute(
      "href",
    ),
  ).toBe("/customers");
  expect(screen.getByText(/past due/)).toBeTruthy();
  const field = screen.getByLabelText("Low margin (%)");
  fireEvent.change(field, { target: { value: "" } });
  expect(screen.getByRole("alert").textContent).toContain("0 to 100");
  expect(api).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/past due/)).toBeNull();
  fireEvent.change(field, { target: { value: "0" } });
  expect(await screen.findByText(/past due/)).toBeTruthy();
  expect(api).toHaveBeenLastCalledWith(expect.stringContaining("margin=0"));
  vi.mocked(api).mockRejectedValueOnce(new Error("Report unavailable"));
  await client.invalidateQueries({ queryKey: ["financial"] });
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Report unavailable",
  );
  expect(screen.queryByText(/past due/)).toBeNull();
  view.unmount();
});
it("preserves paise for signed amounts beyond safe integer precision", () => {
  expect(money("-9007199254740993.01").replaceAll(",", "")).toBe(
    "−₹9007199254740993.01",
  );
});

it("shows the selected period's reported amounts and export controls", async () => {
  vi.mocked(api).mockResolvedValue({
    from: "2026-10-01",
    through: "2026-10-02",
    generatedAt: "2026-10-02T09:00Z",
    health: null,
    credit: "0",
    overdue: "0",
    valuation: "0",
    scores: null,
    summary: {
      revenue: "12.50",
      cost: "11.50",
      gross: "1.00",
      discount: "0",
      expenses: "3.01",
      operating: "-2.01",
      margin: "8.00",
    },
    series: [],
    categories: [],
    ranking: [
      {
        name: "Tea",
        unit: "kg",
        quantity: "1",
        revenue: "12.50",
        cost: "11.50",
        gross: "1.00",
        discount: "0",
        margin: "8.00",
      },
    ],
  });
  const view = render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <Financial base="/shop" page="analytics" days="30" />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  const report = await screen.findByRole("region", {
    name: "Operating profit statement",
  });
  expect(report.textContent).toContain("2026-10-01 to 2026-10-02");
  expect(report.textContent).toContain("−₹2.01");
  expect(
    screen.getByRole("button", {
      name: "Export Top products by net sales CSV",
    }),
  ).toBeTruthy();
  view.unmount();
});
