// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import Purchases from "./Purchases";
import Books from "./Books";
import App from "./App";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Purchases & Books UI", () => {
  it("renders Purchase Bills helper note and Suppliers tab", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/purchases")) {
        return new Response(JSON.stringify({ success: true, data: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/suppliers")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              suppliers: [
                {
                  id: "s1",
                  name: "Metro Wholesale",
                  phone: "9988776655",
                  gstin: null,
                  address: null,
                  currentPayable: "340.00",
                  isActive: true,
                },
              ],
              summary: { totalPayable: "340.00", creditorsCount: 1 },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ success: true, data: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    renderWithQuery(<Purchases businessId="b1" businessName="Test Shop" />);
    expect(
      await screen.findByText(/Adding stock goes into Inventory \(Asset\)/i),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Suppliers" }));
    expect(await screen.findByText("Metro Wholesale")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pay" })).toBeTruthy();
  });

  it("renders Balance Sheet balanced pill, P&L, and Trial Balance", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/accounting/settings")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: { isGstRegistered: true, hasPostedGstEntries: false },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/accounting/balance-sheet")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              assets: [{ code: "1010", name: "Cash in Hand", amount: "50000.00" }],
              totalAssets: "50000.00",
              liabilities: [],
              totalLiabilities: "0.00",
              equity: [
                { code: "3010", name: "Owner's Capital", amount: "50000.00" },
              ],
              totalEquity: "50000.00",
              totalLiabilitiesAndEquity: "50000.00",
              balanceDiff: "0.00",
              isBalanced: true,
              reconciliation: {
                stockValuationCheck: {
                  bookBalance: "0.00",
                  subledgerBalance: "0.00",
                  variance: "0.00",
                },
                arCheck: {
                  bookBalance: "0.00",
                  subledgerBalance: "0.00",
                  variance: "0.00",
                },
                apCheck: {
                  bookBalance: "0.00",
                  subledgerBalance: "0.00",
                  variance: "0.00",
                },
              },
              warnings: [],
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/accounting/profit-and-loss")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              revenueItems: [],
              revenue: "685.71",
              cogs: "510.00",
              grossProfit: "175.71",
              grossMarginPct: "25.62",
              operatingExpenses: [],
              totalOperatingExpenses: "85.00",
              netProfit: "90.71",
              unpricedSaleItemsCount: 0,
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/accounting/trial-balance")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              rows: [
                {
                  code: "1010",
                  name: "Cash in Hand",
                  type: "ASSET",
                  debit: "50000.00",
                  credit: "0.00",
                },
                {
                  code: "3010",
                  name: "Owner's Capital",
                  type: "EQUITY",
                  debit: "0.00",
                  credit: "50000.00",
                },
              ],
              totalDebits: "50000.00",
              totalCredits: "50000.00",
              isBalanced: true,
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ success: true, data: {} }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    renderWithQuery(<Books businessId="b1" businessName="Test Shop" />);
    expect(await screen.findByText(/Balanced · ₹0\.00 diff/)).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Profit & Loss" }));
    expect(await screen.findByText("₹90.71")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Trial Balance" }));
    expect(await screen.findByText("Balanced")).toBeTruthy();
  });

  it("hides Books navigation link from MANAGER", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/auth/me")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              id: "u1",
              name: "Mgr User",
              email: null,
              loginId: "mgr1",
              businesses: [{ id: "b1", name: "Test Shop", role: "MANAGER" }],
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ success: true, data: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    renderWithQuery(<App />);
    expect(await screen.findByRole("link", { name: "Purchases" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Books" })).toBeNull();
  });
});
