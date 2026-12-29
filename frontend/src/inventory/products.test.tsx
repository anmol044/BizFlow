// @vitest-environment jsdom
import { it, expect, vi, afterEach } from "vitest";
import {
  cleanup,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import Products from "./Products";
import { api } from "./api";
vi.mock("./api", () => ({ api: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
function show(manageable: boolean) {
  vi.mocked(api).mockResolvedValue({
    total: 1,
    lowCount: 1,
    outCount: 0,
    manageable,
    items: [
      {
        id: "x",
        name: "Tea",
        category: { name: "Drinks" },
        sku: "T1",
        stock: "1.25",
        unit: "kg",
        minimum: "2",
        sellingPrice: "12.50",
        purchasePrice: "8.01",
      },
    ],
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Products id="shop" categories={[]}>
        Import
      </Products>
    </QueryClientProvider>,
  );
}
it("hides purchase costs and actions for employees", async () => {
  show(false);
  await screen.findByText("Tea");
  expect(screen.queryByText(/8\.01/)).toBeNull();
  expect(screen.queryByText("Adjust")).toBeNull();
  expect(screen.queryByText("Import")).toBeNull();
  fireEvent.click(screen.getByText("Low stock · 1"));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(expect.stringContaining("status=low")),
  );
});
it("shows management tools and prevents archiving stock", async () => {
  show(true);
  await screen.findByText("Adjust");
  expect(screen.getByText(/8\.01/)).toBeTruthy();
  expect(screen.getByText("Archive").hasAttribute("disabled")).toBe(true);
});

it("lets keyboard users focus the product list and identifies column headers", async () => {
  show(true);
  const region = await screen.findByRole("region", { name: "Product list" });
  region.focus();
  expect(document.activeElement).toBe(region);
  expect(
    screen.getByRole("columnheader", { name: "Stock" }).getAttribute("scope"),
  ).toBe("col");
});
