// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import App from "./App";
import TeamStaff from "./TeamStaff";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderWithProviders(ui: React.ReactElement, initialEntries = ["/"]) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </MemoryRouter>,
  );
}

it("shows login when logged out and routes staff to Billing workspace", async () => {
  let authed = false;
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    expect(init?.credentials).toBe("include");
    if (url.endsWith("/api/v1/auth/me")) {
      if (!authed) {
        return jsonResponse({ success: false, error: { code: "INVALID_SESSION" } }, 401);
      }
      return jsonResponse({
        success: true,
        data: {
          id: "u-staff",
          name: "Ravi Kumar",
          email: null,
          loginId: "ravi.cashier",
          businesses: [{ id: "b-1", name: "Gupta Store", role: "EMPLOYEE" }],
        },
      });
    }
    if (url.endsWith("/api/v1/auth/refresh")) {
      return jsonResponse({ success: false, error: { code: "INVALID_SESSION" } }, 401);
    }
    if (url.endsWith("/api/v1/auth/login")) {
      expect(JSON.parse(String(init?.body))).toEqual({
        identifier: "ravi.cashier",
        password: "StrongPassword123!",
      });
      authed = true;
      return jsonResponse({ success: true, data: { userId: "u-staff" } });
    }
    if (url.includes("/dashboard/staff-home")) {
      return jsonResponse({
        success: true,
        data: { myBillsTodayCount: 2, myBilledTodayTotal: "450.00", lowStockCount: 1 },
      });
    }
    throw new Error("Unexpected URL: " + url);
  });
  vi.stubGlobal("fetch", fetchMock);

  renderWithProviders(<App />);
  fireEvent.change(await screen.findByLabelText("Email or username"), {
    target: { value: "ravi.cashier" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "StrongPassword123!" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

  expect(await screen.findByRole("heading", { name: "My Bills Today" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "New Bill" })).toBeTruthy();
  expect(screen.getAllByRole("link", { name: "Daily Expenses" }).length).toBeGreaterThanOrEqual(1);
  expect(screen.getAllByRole("link", { name: "Customers" }).length).toBeGreaterThanOrEqual(1);
  expect(screen.queryByRole("link", { name: "Team & Staff" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Settings" })).toBeNull();
  expect(screen.queryByText("Total Sales")).toBeNull();
});

it("prompts a zero-business owner to create their first shop", async () => {
  let hasShop = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/v1/auth/me")) {
        return jsonResponse({
          success: true,
          data: {
            id: "u-owner",
            name: "Asha Gupta",
            email: "asha@shop.com",
            loginId: null,
            businesses: hasShop
              ? [{ id: "b-1", name: "Gupta Kirana", role: "OWNER" }]
              : [],
          },
        });
      }
      if (url.endsWith("/api/v1/businesses") && init?.method === "POST") {
        hasShop = true;
        return jsonResponse(
          { success: true, data: { id: "b-1", name: "Gupta Kirana" } },
          201,
        );
      }
      if (url.includes("/dashboard/home")) {
        return jsonResponse({
          success: true,
          data: {
            range: { from: "2026-12-01", to: "2026-12-19", daysInPeriod: 19, granularity: "day" },
            pulse: {
              netSales: "0.00", totalRevenue: "0.00", totalBilled: "0.00", billCount: 0,
              paymentSplit: { cash: "0.00", upi: "0.00", debitCard: "0.00", creditCard: "0.00", udhaar: "0.00" },
              cogs: "0.00", grossProfit: "0.00", operatingCost: "0.00", operatingExpensesOnly: "0.00",
              stockLoss: "0.00", netProfit: "0.00", netCashFlow: "0.00", operatingCashFlow: "0.00",
              expectedDrawerCash: "0.00", bankDigitalBalance: "0.00",
            },
            profitAndLoss: {
              netSales: "0.00", otherIncome: "0.00", revenue: "0.00", cogs: "0.00",
              grossProfit: "0.00", operatingCost: "0.00", operatingExpensesOnly: "0.00",
              stockLoss: "0.00", netProfit: "0.00", unpricedSaleItemsCount: 0,
            },
            cashFlow: {
              from: "2026-12-01", to: "2026-12-19",
              openingLiquidCash: "0.00", openingDrawerCash: "0.00", openingBankCash: "0.00",
              operating: {
                cashAndDigitalSales: "0.00", udhaarCollected: "0.00", purchasesPaid: "0.00",
                suppliersPaid: "0.00", operatingExpensesPaid: "0.00", staffAdvancesNet: "0.00",
                gstTaxPaid: "0.00", otherOperating: "0.00", netOperatingCashFlow: "0.00",
              },
              financing: { ownerCapitalIn: "0.00", ownerDrawingsOut: "0.00", netFinancingCashFlow: "0.00" },
              openingAdjustments: "0.00", drawerNetTransfer: "0.00", bankNetTransfer: "0.00",
              netCashChange: "0.00", expectedDrawerCash: "0.00", closingLiquidCash: "0.00",
              closingDrawerCash: "0.00", closingBankCash: "0.00", isReconciled: true, drawerReconciled: true,
            },
            operatingCostBreakdown: [],
            trend: [],
            ratios: {
              grossMarginPct: { value: null, unit: "pct", statusNote: "NO_SALES" },
              netProfitMarginPct: { value: null, unit: "pct", statusNote: "NO_SALES" },
              operatingCostRatioPct: { value: null, unit: "pct", statusNote: "NO_SALES" },
              dsoDays: { value: null, unit: "days", statusNote: "NO_CREDIT_SALES" },
              dioDays: { value: null, unit: "days", statusNote: "NO_COGS" },
              currentRatio: { value: null, unit: "ratio", statusNote: "NO_LIABILITIES" },
              quickRatio: { value: null, unit: "ratio", statusNote: "NO_LIABILITIES" },
              cogsRatioPct: { value: null, unit: "pct", statusNote: "NO_SALES" },
              shrinkageRatioPct: { value: null, unit: "pct", statusNote: "NO_SALES" },
              cashRealizationPct: { value: null, unit: "pct", statusNote: "NO_SALES" },
              inventoryTurnoverAnnualized: { value: null, unit: "ratio", statusNote: "NO_COGS" },
              dpoDays: { value: null, unit: "days", statusNote: "NO_CREDIT_PURCHASES" },
              cashConversionCycleDays: { value: null, unit: "days", statusNote: "MISSING_COMPONENT" },
              breakEvenSales: { value: null, unit: "currency", statusNote: "NO_SALES" },
              udhaarSharePct: { value: null, unit: "pct", statusNote: "NO_SALES" },
              avgBillValue: { value: null, unit: "currency", statusNote: "NO_BILLS" },
            },
            balanceSheetHealthy: { isBalanced: true, balanceDiff: "0.00", unpricedSaleItemsCount: 0 },
            alerts: {
              pendingUdhaarTotal: "0.00", pendingUdhaarCustomers: 0, overdueUdhaarTotal: "0.00",
              supplierPayableTotal: "0.00", supplierPayableCount: 0, lowStockCount: 0,
              deadStockCount: 0, deadStockValue: "0.00", unpricedSaleItemsCount: 0, unpricedStockCount: 0,
            },
          },
        });
      }
      throw new Error("Unexpected URL: " + url);
    }),
  );

  renderWithProviders(<App />);
  fireEvent.change(await screen.findByLabelText("Shop name"), {
    target: { value: "Gupta Kirana" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Create shop" }));

  expect(await screen.findByRole("link", { name: "Team & Staff" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Settings" })).toBeTruthy();
});

it("enforces Owner vs Manager controls in TeamStaff and calls PATCH", async () => {
  const members = [
    {
      role: "OWNER",
      isActive: true,
      user: { id: "u-1", name: "Asha", email: "asha@shop.com", loginId: null },
    },
    {
      role: "MANAGER",
      isActive: true,
      user: { id: "u-2", name: "Meena", email: null, loginId: "meena.mgr" },
    },
    {
      role: "EMPLOYEE",
      isActive: true,
      user: { id: "u-3", name: "Ravi", email: null, loginId: "ravi.staff" },
    },
  ];
  const calls: Array<{ url: string; method?: string; body?: string }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, method: init?.method, body: init?.body ? String(init.body) : undefined });
      expect(init?.credentials).toBe("include");
      if (url.includes("/members")) {
        return jsonResponse({ success: true, data: members });
      }
      if (url.includes("/staff/u-3") && init?.method === "PATCH") {
        return jsonResponse({
          success: true,
          data: { id: "u-3", name: "Ravi", email: null, loginId: "ravi.staff", role: "EMPLOYEE", isActive: false },
        });
      }
      if (url.includes("/dashboard/home")) {
        return jsonResponse({
          success: true,
          data: {
            range: { from: "2026-12-01", to: "2026-12-19", daysInPeriod: 19, granularity: "day" },
            pulse: {
              netSales: "0.00", totalRevenue: "0.00", totalBilled: "0.00", billCount: 0,
              paymentSplit: { cash: "0.00", upi: "0.00", debitCard: "0.00", creditCard: "0.00", udhaar: "0.00" },
              cogs: "0.00", grossProfit: "0.00", operatingCost: "0.00", operatingExpensesOnly: "0.00",
              stockLoss: "0.00", netProfit: "0.00", netCashFlow: "0.00", operatingCashFlow: "0.00",
              expectedDrawerCash: "0.00", bankDigitalBalance: "0.00",
            },
            profitAndLoss: {
              netSales: "0.00", otherIncome: "0.00", revenue: "0.00", cogs: "0.00",
              grossProfit: "0.00", operatingCost: "0.00", operatingExpensesOnly: "0.00",
              stockLoss: "0.00", netProfit: "0.00", unpricedSaleItemsCount: 0,
            },
            cashFlow: {
              from: "2026-12-01", to: "2026-12-19",
              openingLiquidCash: "0.00", openingDrawerCash: "0.00", openingBankCash: "0.00",
              operating: {
                cashAndDigitalSales: "0.00", udhaarCollected: "0.00", purchasesPaid: "0.00",
                suppliersPaid: "0.00", operatingExpensesPaid: "0.00", staffAdvancesNet: "0.00",
                gstTaxPaid: "0.00", otherOperating: "0.00", netOperatingCashFlow: "0.00",
              },
              financing: { ownerCapitalIn: "0.00", ownerDrawingsOut: "0.00", netFinancingCashFlow: "0.00" },
              openingAdjustments: "0.00", drawerNetTransfer: "0.00", bankNetTransfer: "0.00",
              netCashChange: "0.00", expectedDrawerCash: "0.00", closingLiquidCash: "0.00",
              closingDrawerCash: "0.00", closingBankCash: "0.00", isReconciled: true, drawerReconciled: true,
            },
            operatingCostBreakdown: [],
            trend: [],
            ratios: {
              grossMarginPct: { value: null, unit: "pct", statusNote: "NO_SALES" },
              netProfitMarginPct: { value: null, unit: "pct", statusNote: "NO_SALES" },
              operatingCostRatioPct: { value: null, unit: "pct", statusNote: "NO_SALES" },
              dsoDays: { value: null, unit: "days", statusNote: "NO_CREDIT_SALES" },
              dioDays: { value: null, unit: "days", statusNote: "NO_COGS" },
              currentRatio: { value: null, unit: "ratio", statusNote: "NO_LIABILITIES" },
              quickRatio: { value: null, unit: "ratio", statusNote: "NO_LIABILITIES" },
              cogsRatioPct: { value: null, unit: "pct", statusNote: "NO_SALES" },
              shrinkageRatioPct: { value: null, unit: "pct", statusNote: "NO_SALES" },
              cashRealizationPct: { value: null, unit: "pct", statusNote: "NO_SALES" },
              inventoryTurnoverAnnualized: { value: null, unit: "ratio", statusNote: "NO_COGS" },
              dpoDays: { value: null, unit: "days", statusNote: "NO_CREDIT_PURCHASES" },
              cashConversionCycleDays: { value: null, unit: "days", statusNote: "MISSING_COMPONENT" },
              breakEvenSales: { value: null, unit: "currency", statusNote: "NO_SALES" },
              udhaarSharePct: { value: null, unit: "pct", statusNote: "NO_SALES" },
              avgBillValue: { value: null, unit: "currency", statusNote: "NO_BILLS" },
            },
            balanceSheetHealthy: { isBalanced: true, balanceDiff: "0.00", unpricedSaleItemsCount: 0 },
            alerts: {
              pendingUdhaarTotal: "0.00", pendingUdhaarCustomers: 0, overdueUdhaarTotal: "0.00",
              supplierPayableTotal: "0.00", supplierPayableCount: 0, lowStockCount: 0,
              deadStockCount: 0, deadStockValue: "0.00", unpricedSaleItemsCount: 0, unpricedStockCount: 0,
            },
          },
        });
      }
      throw new Error("Unexpected URL: " + url);
    }),
  );

  const { unmount } = renderWithProviders(
    <TeamStaff businessId="b-1" businessName="Gupta Kirana" currentRole="OWNER" />,
  );
  expect(await screen.findByText("Owner account")).toBeTruthy();
  expect(screen.getByRole("option", { name: "Manager" })).toBeTruthy();
  expect(screen.getAllByRole("button", { name: "Deactivate" })).toHaveLength(2);
  unmount();

  renderWithProviders(
    <TeamStaff businessId="b-1" businessName="Gupta Kirana" currentRole="MANAGER" />,
  );
  expect(await screen.findByText("Managed by Owner")).toBeTruthy();
  expect(screen.queryByRole("option", { name: "Manager" })).toBeNull();
  const buttons = screen.getAllByRole("button", { name: "Deactivate" });
  expect(buttons).toHaveLength(1);
  fireEvent.click(buttons[0]);

  await waitFor(() => {
    expect(
      calls.some(
        (c) =>
          c.url.endsWith("/api/v1/businesses/b-1/staff/u-3") &&
          c.method === "PATCH" &&
          c.body === JSON.stringify({ isActive: false }),
      ),
    ).toBe(true);
  });
});
