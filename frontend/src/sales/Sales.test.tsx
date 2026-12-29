// @vitest-environment jsdom
import { it, expect, vi, afterEach } from "vitest";
import { render, fireEvent, screen, cleanup } from "@testing-library/react";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import { api } from "../inventory/api";
import { Billing } from "./Sales";
import { add, issue, price, scanItem } from "./draft";
vi.mock("../inventory/api", () => ({ api: vi.fn() }));
afterEach(cleanup);
const tea = {
  id: "a",
  name: "Tea",
  stock: "0.125",
  sku: "001",
  unit: "kg",
  sellingPrice: "2345.5",
};
it("handles exact quantities and avoids duplicate draft lines", () => {
  const lines = add([], tea);
  expect(lines[0].quantity).toBe("0.125");
  expect(add(lines, tea)).toHaveLength(1);
  expect(add([], { ...tea, stock: "0" })).toHaveLength(0);
  expect(price(tea.sellingPrice)).toBe("₹2,345.50");
  expect(issue(lines[0])).toBeUndefined();
  for (const quantity of ["0", "-1", "0.0001", "0.126", "NaN", "1e1"])
    expect(issue({ product: tea, quantity })).toBeTruthy();
});
it("loads a scoped catalog and edits a multi-product draft without posting a sale", async () => {
  vi.mocked(api).mockResolvedValue({
    total: 3,
    items: [
      tea,
      { ...tea, id: "b", name: "Rice", stock: "12" },
      { ...tea, id: "c", name: "Salt", stock: "0" },
    ],
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Billing id="shop" />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByLabelText("Add Tea"));
  fireEvent.click(screen.getByLabelText("Add Rice"));
  expect(screen.getByLabelText("Add Salt").hasAttribute("disabled")).toBe(true);
  fireEvent.change(screen.getByLabelText("Quantity for Tea"), {
    target: { value: "0.126" },
  });
  expect(screen.getByRole("alert").textContent).toContain("exceeds");
  fireEvent.click(screen.getByLabelText("Remove Tea"));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByLabelText("Quantity for Rice")).toBeTruthy();
  expect(api).toHaveBeenCalledWith(
    expect.stringContaining("/businesses/shop/inventory/products?"),
  );
  expect(api).toHaveBeenCalledTimes(1);
});
it("rounds fractional line amounts before discount and tax and requires a saved profile for credit", async () => {
  vi.mocked(api).mockResolvedValue({
    total: 1,
    items: [{ ...tea, stock: "2", sellingPrice: "10.01" }],
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Billing id="shop" />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByLabelText("Add Tea"));
  const change = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  change("Quantity for Tea", "0.5");
  change("Line discount (₹)", "0.01");
  change("Tax (%)", "5.50");
  expect(screen.getAllByText("₹5.28")).toHaveLength(3);
  fireEvent.change(screen.getByRole("combobox"), {
    target: { value: "CREDIT" },
  });
  const button = screen.getByText("Issue invoice");
  expect(button.hasAttribute("disabled")).toBe(true);
  change("Customer name", "Shop customer");
  expect(button.hasAttribute("disabled")).toBe(true);
  vi.mocked(api).mockResolvedValue({ rows: [{ name: "Amit", id: "buyer" }] });
  fireEvent.click(screen.getByText("Choose customer profile"));
  await screen.findByText(/Amit/);
  change("Customer profile", "buyer");
  expect(button.hasAttribute("disabled")).toBe(false);
});

it("adds repeat scans without duplicate rows and respects pack stock", () => {
  const product = {
    ...tea,
    kind: "PACKAGED" as const,
    unit: "pack",
    stock: "2",
  };
  const first = scanItem([], product);
  const second = scanItem(first, product);
  expect(second).toHaveLength(1);
  expect(second[0].quantity).toBe("2");
  expect(() => scanItem(second, product)).toThrow(/stock/);
  expect(() => scanItem(first, { ...product, sellingPrice: "99" })).toThrow(
    /Price/,
  );
  expect(issue({ product, quantity: "0.5" })).toMatch(/whole/);
});
it("focuses the exact barcode field with F2 and adds the matched item", async () => {
  vi.mocked(api).mockResolvedValue({ total: 1, items: [tea] });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Billing id="shop" />
    </QueryClientProvider>,
  );
  const code = await screen.findByLabelText("Scan barcode");
  fireEvent.keyDown(window, { key: "F2" });
  expect(document.activeElement).toBe(code);
  fireEvent.change(code, { target: { value: "00123" } });
  fireEvent.click(screen.getByText("Add by code"));
  await screen.findByLabelText("Quantity for Tea");
  expect(api).toHaveBeenCalledWith(
    "/businesses/shop/inventory/products?barcode=00123",
  );
  fireEvent.keyDown(window, { key: "/" });
  expect(document.activeElement).toBe(screen.getByLabelText("Search products"));
});

it("previews net paid, cash change and digital overpayment", async () => {
  vi.mocked(api).mockResolvedValue({
    total: 1,
    items: [{ ...tea, stock: "10", sellingPrice: "100.25" }],
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Billing id="shop" />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByLabelText("Add Tea"));
  fireEvent.keyDown(window, { key: "F8" });
  expect(document.activeElement).toBe(screen.getByLabelText("Payment method"));
  const change = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  change("Payment method", "SPLIT");
  change("Cash received (₹)", "100");
  change("UPI (₹)", "20");
  change("Card (₹)", "10.25");
  expect(screen.getByText("₹30.00")).toBeTruthy();
  expect(screen.getByText("Issue invoice").hasAttribute("disabled")).toBe(
    false,
  );
  change("Card (₹)", "81");
  expect(screen.getByText("Issue invoice").hasAttribute("disabled")).toBe(true);
  expect(screen.getByRole("alert").textContent).toContain("exceed");
});
it("parks via F4, resumes with refreshed stock and flags a changed price", async () => {
  const product = { ...tea, stock: "5", sellingPrice: "22" };
  vi.mocked(api).mockImplementation(async (path, method) => {
    if (path.endsWith("/parked/h"))
      return {
        requestId: "h",
        revision: 1,
        customer: "Jay",
        lines: [{ product, quantity: "2", priceChanged: true }],
      };
    if (path.endsWith("/parked"))
      return method === "POST"
        ? { id: "h" }
        : [
            {
              id: "h",
              revision: 1,
              count: 1,
              customer: "Jay",
              updatedAt: "2026-01-01",
            },
          ];
    return { total: 1, items: [product] };
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Billing id="shop" />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByLabelText("Add Tea"));
  fireEvent.keyDown(window, { key: "F4" });
  await screen.findByText(/Bill parked/);
  expect(screen.queryByLabelText("Quantity for Tea")).toBeNull();
  fireEvent.click(screen.getByText("Parked bills"));
  fireEvent.click(await screen.findByText("Resume"));
  await screen.findByText(/Prices changed/);
  expect(
    (screen.getByLabelText("Quantity for Tea") as HTMLInputElement).value,
  ).toBe("2");
  expect(screen.getByText("Update parked bill")).toBeTruthy();
});
