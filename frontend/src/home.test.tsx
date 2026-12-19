// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { OwnerHome, ManagerHome, StaffHome } from "./Home";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function wrap(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Role-aware Home Dashboard", () => {
  it("renders OwnerHome KPIs, P&L, Cash Flow, ratios toggle, and alerts", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            range: { from: "2026-12-01", to: "2026-12-19", daysInPeriod: 19, granularity: "day" },
            pulse: {
              netSales: "1000.00", totalRevenue: "1000.00", totalBilled: "1000.00", billCount: 1,
              paymentSplit: { cash: "400.00", upi: "300.00", debitCard: "0.00", creditCard: "0.00", udhaar: "300.00" },
              cogs: "500.00", grossProfit: "500.00", operatingCost: "100.00", operatingExpensesOnly: "50.00",
              stockLoss: "50.00", netProfit: "400.00", netCashFlow: "1670.00", operatingCashFlow: "-230.00",
              expectedDrawerCash: "2050.00", bankDigitalBalance: "1120.00",
            },
            profitAndLoss: {
              netSales: "1000.00", otherIncome: "0.00", revenue: "1000.00", cogs: "500.00",
              grossProfit: "500.00", operatingCost: "100.00", operatingExpensesOnly: "50.00",
              stockLoss: "50.00", netProfit: "400.00", unpricedSaleItemsCount: 0,
            },
            cashFlow: {
              from: "2026-12-01", to: "2026-12-19",
              openingLiquidCash: "0.00", openingDrawerCash: "0.00", openingBankCash: "0.00",
              operating: {
                cashAndDigitalSales: "700.00", udhaarCollected: "100.00", purchasesPaid: "-600.00",
                suppliersPaid: "-150.00", operatingExpensesPaid: "-50.00", staffAdvancesNet: "-200.00",
                gstTaxPaid: "-30.00", otherOperating: "0.00", netOperatingCashFlow: "-230.00",
              },
              financing: { ownerCapitalIn: "2000.00", ownerDrawingsOut: "-100.00", netFinancingCashFlow: "1900.00" },
              openingAdjustments: "1500.00", drawerNetTransfer: "-500.00", bankNetTransfer: "500.00",
              netCashChange: "1670.00", expectedDrawerCash: "2050.00", closingLiquidCash: "3170.00",
              closingDrawerCash: "2050.00", closingBankCash: "1120.00", isReconciled: true, drawerReconciled: true,
            },
            operatingCostBreakdown: [
              { code: "5110", name: "Tea & Snacks", amount: "50.00", pctOfOpex: "50.0", pctOfNetSales: "5.0" },
            ],
            trend: [],
            ratios: {
              grossMarginPct: { value: "50.00", unit: "pct" },
              netProfitMarginPct: { value: "40.00", unit: "pct" },
              operatingCostRatioPct: { value: "10.00", unit: "pct" },
              dsoDays: { value: "0.7", unit: "days" },
              dioDays: { value: "0.9", unit: "days", usesFallback: true },
              currentRatio: { value: "18.27", unit: "ratio" },
              quickRatio: { value: "15.32", unit: "ratio" },
              cogsRatioPct: { value: "50.00", unit: "pct" },
              shrinkageRatioPct: { value: "5.00", unit: "pct" },
              cashRealizationPct: { value: "80.00", unit: "pct" },
              inventoryTurnoverAnnualized: { value: null, unit: "ratio", statusNote: "INSUFFICIENT_HISTORY" },
              dpoDays: { value: "0.6", unit: "days" },
              cashConversionCycleDays: { value: "1.0", unit: "days" },
              breakEvenSales: { value: "200.00", unit: "currency" },
              udhaarSharePct: { value: "30.00", unit: "pct" },
              avgBillValue: { value: "1000.00", unit: "currency" },
            },
            balanceSheetHealthy: { isBalanced: true, balanceDiff: "0.00", unpricedSaleItemsCount: 0 },
            alerts: {
              pendingUdhaarTotal: "200.00", pendingUdhaarCustomers: 1, overdueUdhaarTotal: "0.00",
              supplierPayableTotal: "250.00", supplierPayableCount: 1, lowStockCount: 2,
              deadStockCount: 0, deadStockValue: "0.00", unpricedSaleItemsCount: 0, unpricedStockCount: 0,
            },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    wrap(<OwnerHome businessId="b1" businessName="Test Shop" />);
    expect(await screen.findByText("Balance Sheet: Balanced")).toBeTruthy();
    expect(screen.getByText("50.00%")).toBeTruthy();
    expect(screen.getByText(/Low-stock items/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "View all 16 ratios" }));
    expect(screen.getByText("Break-Even Sales")).toBeTruthy();
    expect(screen.getByText("Needs 7+ days")).toBeTruthy();
  });

  it("renders ManagerHome operational metrics without profit labels", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            date: "2026-12-19", todayBilled: "1000.00", billCount: 3,
            paymentSplit: { cash: "400.00", upi: "300.00", debitCard: "0.00", creditCard: "0.00", udhaar: "300.00" },
            expectedDrawerCash: "2050.00", todayExpensesTotal: "50.00",
            lowStockCount: 2, pendingUdhaarTotal: "200.00", pendingUdhaarCustomers: 1, supplierPayableCount: 1,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    wrap(<ManagerHome businessId="b1" businessName="Test Shop" />);
    expect(await screen.findByText("Operations Home")).toBeTruthy();
    expect(await screen.findByText("Expected Drawer Cash")).toBeTruthy();
    expect(screen.queryByText("Net Profit")).toBeNull();
  });

  it("renders StaffHome quick actions", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: { myBillsTodayCount: 4, myBilledTodayTotal: "1200.00", lowStockCount: 1 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    wrap(<StaffHome businessId="b1" businessName="Test Shop" />);
    expect(await screen.findByText("My Bills Today")).toBeTruthy();
    expect(screen.getByRole("link", { name: "New Bill" })).toBeTruthy();
  });
});
