import { lazy, Suspense, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Info } from "lucide-react";
import {
  getDashboardHome,
  getDashboardOperations,
  getStaffHome,
  type RatioMetric,
} from "./api";
import { formatInrString, formatPaise, parsePaise } from "./gst";

const HomeTrendChart = lazy(() => import("./HomeTrendChart"));

type DatePreset = "TODAY" | "WEEK" | "DAYS_30" | "MONTH" | "CUSTOM";

function istDate(offsetDays = 0) {
  return new Date(Date.now() + 5.5 * 3600000 + offsetDays * 86400000)
    .toISOString()
    .slice(0, 10);
}

function istMonthStart() {
  const d = new Date(Date.now() + 5.5 * 3600000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

const STATUS_LABELS: Record<string, string> = {
  NO_SALES: "No sales yet",
  NO_LIABILITIES: "No dues",
  NO_CREDIT_SALES: "No Udhaar sales",
  NO_CREDIT_PURCHASES: "No credit buys",
  NO_COGS: "No cost data",
  NO_INVENTORY: "No stock value",
  NO_GROSS_MARGIN: "Zero/neg. margin",
  NO_BILLS: "No bills yet",
  MISSING_COMPONENT: "Needs DSO/DIO/DPO",
  INSUFFICIENT_HISTORY: "Needs 7+ days",
};

function formatRatioValue(metric: RatioMetric): string {
  if (metric.value === null) return "—";
  if (metric.unit === "pct") return `${metric.value}%`;
  if (metric.unit === "days") return `${metric.value} d`;
  if (metric.unit === "currency") return formatInrString(metric.value);
  return `${metric.value}x`;
}

function ratioSubNote(metric: RatioMetric): string {
  if (metric.value === null) {
    return STATUS_LABELS[metric.statusNote ?? ""] ?? "Not available";
  }
  if (metric.usesFallback) return "Uses closing stock";
  return "";
}

function isNonZero(moneyStr: string): boolean {
  const p = parsePaise(moneyStr);
  return p !== null && p !== 0n;
}

function isPositive(moneyStr: string): boolean {
  const p = parsePaise(moneyStr);
  return p !== null && p > 0n;
}

export function OwnerHome({
  businessId,
  businessName,
}: {
  businessId: string;
  businessName: string;
}) {
  const [preset, setPreset] = useState<DatePreset>("MONTH");
  const [customFrom, setCustomFrom] = useState(() => istMonthStart());
  const [customTo, setCustomTo] = useState(() => istDate(0));
  const [showAllRatios, setShowAllRatios] = useState(false);

  const { from, to } = useMemo(() => {
    if (preset === "TODAY") return { from: istDate(0), to: istDate(0) };
    if (preset === "WEEK") return { from: istDate(-6), to: istDate(0) };
    if (preset === "DAYS_30") return { from: istDate(-29), to: istDate(0) };
    if (preset === "MONTH") return { from: istMonthStart(), to: istDate(0) };
    return { from: customFrom, to: customTo };
  }, [customFrom, customTo, preset]);

  const homeQuery = useQuery({
    queryKey: ["dashboard-home", businessId, from, to],
    queryFn: () => getDashboardHome(businessId, { from, to }),
  });

  const data = homeQuery.data;

  const isBrandNew =
    data &&
    data.pulse.billCount === 0 &&
    !isNonZero(data.pulse.netSales) &&
    !isNonZero(data.cashFlow.closingLiquidCash) &&
    !isNonZero(data.cashFlow.openingLiquidCash);

  return (
    <div className="stack">
      <div className="row flex-wrap" style={{ gap: 10 }}>
        <div>
          <h2>Home</h2>
          <small>{businessName} · Live overview</small>
        </div>
        {data && (
          <Link
            to="/books"
            className={
              data.balanceSheetHealthy.isBalanced ? "pill-balanced" : "pill-warn"
            }
            style={{ textDecoration: "none" }}
          >
            {data.balanceSheetHealthy.isBalanced
              ? "Balance Sheet: Balanced"
              : `Balance Sheet diff: ${formatInrString(data.balanceSheetHealthy.balanceDiff)}`}
          </Link>
        )}
      </div>

      <div className="row flex-wrap" style={{ gap: 8 }}>
        <div className="chip-group" role="group" aria-label="Home date range">
          {(
            [
              ["TODAY", "Today"],
              ["WEEK", "7 Days"],
              ["DAYS_30", "30 Days"],
              ["MONTH", "This Month"],
              ["CUSTOM", "Custom"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              className={`chip ${preset === k ? "chip-active" : ""}`}
              onClick={() => setPreset(k)}
            >
              {label}
            </button>
          ))}
        </div>
        {preset === "CUSTOM" && (
          <div className="row" style={{ gap: 8 }}>
            <input
              type="date"
              aria-label="From date"
              className="date-input"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
            />
            <input
              type="date"
              aria-label="To date"
              className="date-input"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
            />
          </div>
        )}
      </div>

      {homeQuery.isLoading ? (
        <section>Loading live dashboard…</section>
      ) : homeQuery.isError || !data ? (
        <section className="alert alert-error">
          Could not load live dashboard data.
        </section>
      ) : (
        <>
          {isBrandNew && (
            <section aria-labelledby="setup-guide-heading">
              <h2 id="setup-guide-heading" className="mb-3">
                Get started with {businessName}
              </h2>
              <div className="setup-checklist">
                <Link className="alert-row" to="/inventory">
                  <span>1. Add your first products to stock</span>
                  <ArrowRight size={15} aria-hidden />
                </Link>
                <Link className="alert-row" to="/sales">
                  <span>2. Make a test bill at the counter</span>
                  <ArrowRight size={15} aria-hidden />
                </Link>
                <Link className="alert-row" to="/books">
                  <span>3. Add opening cash &amp; bank balance in Books</span>
                  <ArrowRight size={15} aria-hidden />
                </Link>
              </div>
            </section>
          )}

          {/* Zone 1: 4 Pulse Cards */}
          <div className="home-grid-4">
            <section className="kpi-card">
              <small>Net Sales</small>
              <div className="kpi-value">{formatInrString(data.pulse.netSales)}</div>
              <div className="kpi-sub">
                {data.pulse.billCount} bills · Cash {formatInrString(data.pulse.paymentSplit.cash)} · UPI{" "}
                {formatInrString(data.pulse.paymentSplit.upi)} · Card{" "}
                {formatPaise(
                  (parsePaise(data.pulse.paymentSplit.debitCard) ?? 0n) +
                    (parsePaise(data.pulse.paymentSplit.creditCard) ?? 0n),
                )}{" "}
                · Udhaar {formatInrString(data.pulse.paymentSplit.udhaar)}
              </div>
            </section>

            <section className="kpi-card">
              <small>Profit</small>
              <div
                className={`kpi-value ${
                  (parsePaise(data.pulse.netProfit) ?? 0n) < 0n ? "text-err" : ""
                }`}
              >
                {formatInrString(data.pulse.netProfit)}
              </div>
              <div className="kpi-sub">
                Gross {formatInrString(data.pulse.grossProfit)} · Net{" "}
                {formatInrString(data.pulse.netProfit)}
              </div>
            </section>

            <section className="kpi-card">
              <small>Operating Cost</small>
              <div className="kpi-value">
                {formatInrString(data.pulse.operatingCost)}
              </div>
              <div className="kpi-sub">Excludes stock &amp; COGS</div>
            </section>

            <section className="kpi-card">
              <small>Net Cash Flow</small>
              <div
                className={`kpi-value ${
                  (parsePaise(data.pulse.netCashFlow) ?? 0n) < 0n ? "text-err" : ""
                }`}
              >
                {formatInrString(data.pulse.netCashFlow)}
              </div>
              <div className="kpi-sub">
                Drawer {formatInrString(data.pulse.expectedDrawerCash)} · Bank{" "}
                {formatInrString(data.pulse.bankDigitalBalance)}
              </div>
            </section>
          </div>

          {/* Zone 2: P&L vs Cash Flow */}
          <div className="home-grid-2">
            <section aria-labelledby="home-pnl-heading">
              <div className="row mb-2">
                <h2 id="home-pnl-heading">Profit &amp; Loss</h2>
                <Link className="meta-line" to="/books">
                  Open Books →
                </Link>
              </div>
              <div className="bs-row">
                <span>Net Sales</span>
                <strong className="num-col">
                  {formatInrString(data.profitAndLoss.netSales)}
                </strong>
              </div>
              {isNonZero(data.profitAndLoss.otherIncome) && (
                <div className="bs-row">
                  <span>Other Income (Inventory Gain)</span>
                  <strong className="num-col">
                    {formatInrString(data.profitAndLoss.otherIncome)}
                  </strong>
                </div>
              )}
              <div className="bs-row">
                <span>Less: Cost of Goods Sold</span>
                <strong className="num-col">
                  -{formatInrString(data.profitAndLoss.cogs)}
                </strong>
              </div>
              <div className="bs-row" style={{ fontWeight: 700 }}>
                <span>Gross Profit</span>
                <span className="num-col">
                  {formatInrString(data.profitAndLoss.grossProfit)}
                </span>
              </div>
              <div className="bs-row">
                <span>Less: Operating Cost</span>
                <strong className="num-col">
                  -{formatInrString(data.profitAndLoss.operatingCost)}
                </strong>
              </div>
              <div className="bs-total">
                <span>Net Profit</span>
                <span className="num-col">
                  {formatInrString(data.profitAndLoss.netProfit)}
                </span>
              </div>
              {data.profitAndLoss.unpricedSaleItemsCount > 0 && (
                <p className="helper-note mt-3">
                  {data.profitAndLoss.unpricedSaleItemsCount} sold item(s) lack a
                  cost price. <Link to="/inventory">Update costs →</Link>
                </p>
              )}
            </section>

            <section aria-labelledby="home-cf-heading">
              <div className="row mb-2">
                <h2 id="home-cf-heading">Cash Flow</h2>
                <span
                  className={
                    data.cashFlow.isReconciled ? "pill-balanced" : "pill-warn"
                  }
                >
                  {data.cashFlow.isReconciled ? "Reconciled" : "Check diff"}
                </span>
              </div>
              <div className="bs-row">
                <span>Cash &amp; digital sales</span>
                <strong className="num-col text-ok">
                  {formatInrString(data.cashFlow.operating.cashAndDigitalSales)}
                </strong>
              </div>
              <div className="bs-row">
                <span>Udhaar collected</span>
                <strong className="num-col text-ok">
                  {formatInrString(data.cashFlow.operating.udhaarCollected)}
                </strong>
              </div>
              <div className="bs-row">
                <span>Purchases &amp; suppliers paid</span>
                <strong className="num-col">
                  {formatPaise(
                    (parsePaise(data.cashFlow.operating.purchasesPaid) ?? 0n) +
                      (parsePaise(data.cashFlow.operating.suppliersPaid) ?? 0n),
                  )}
                </strong>
              </div>
              <div className="bs-row">
                <span>Operating expenses paid</span>
                <strong className="num-col">
                  {formatInrString(data.cashFlow.operating.operatingExpensesPaid)}
                </strong>
              </div>
              {isNonZero(data.cashFlow.operating.staffAdvancesNet) && (
                <div className="bs-row">
                  <span>Staff advances (Asset)</span>
                  <strong className="num-col">
                    {formatInrString(data.cashFlow.operating.staffAdvancesNet)}
                  </strong>
                </div>
              )}
              {isNonZero(data.cashFlow.operating.gstTaxPaid) && (
                <div className="bs-row">
                  <span>GST paid</span>
                  <strong className="num-col">
                    {formatInrString(data.cashFlow.operating.gstTaxPaid)}
                  </strong>
                </div>
              )}
              <div className="bs-row" style={{ fontWeight: 700 }}>
                <span>Net Operating Cash</span>
                <span className="num-col">
                  {formatInrString(data.cashFlow.operating.netOperatingCashFlow)}
                </span>
              </div>
              {(isNonZero(data.cashFlow.financing.ownerCapitalIn) ||
                isNonZero(data.cashFlow.financing.ownerDrawingsOut)) && (
                <div className="bs-row">
                  <span>Owner capital / drawings</span>
                  <strong className="num-col">
                    {formatInrString(data.cashFlow.financing.netFinancingCashFlow)}
                  </strong>
                </div>
              )}
              {isNonZero(data.cashFlow.openingAdjustments) && (
                <div className="bs-row">
                  <span>Opening balances added</span>
                  <strong className="num-col">
                    {formatInrString(data.cashFlow.openingAdjustments)}
                  </strong>
                </div>
              )}
              <div className="bs-total">
                <span>
                  {formatInrString(data.cashFlow.openingLiquidCash)} → Closing
                </span>
                <span className="num-col">
                  {formatInrString(data.cashFlow.closingLiquidCash)}
                </span>
              </div>
            </section>
          </div>

          {/* Trend Chart */}
          <Suspense fallback={<section>Loading chart…</section>}>
            <HomeTrendChart data={data.trend} />
          </Suspense>

          {/* Operating Cost Breakdown */}
          <section aria-labelledby="opex-breakdown-heading">
            <h2 id="opex-breakdown-heading" className="mb-2">
              Operating Cost Breakdown
            </h2>
            {data.operatingCostBreakdown.length === 0 ? (
              <p className="meta-line">No operating costs in this period.</p>
            ) : (
              <div>
                {data.operatingCostBreakdown.map((item) => (
                  <div className="cost-bar-row" key={item.code}>
                    <div className="row" style={{ fontSize: 13 }}>
                      <span>{item.name}</span>
                      <span>
                        <strong>{formatInrString(item.amount)}</strong>{" "}
                        <small>
                          ({item.pctOfOpex}% of OpEx
                          {item.pctOfNetSales !== null
                            ? ` · ${item.pctOfNetSales}% of Sales`
                            : ""}
                          )
                        </small>
                      </span>
                    </div>
                    <div className="cost-bar-track">
                      <div
                        className="cost-bar-fill"
                        style={{
                          width: `${Math.min(100, Math.max(2, Number(item.pctOfOpex)))}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Zone 3: Store Ratios */}
          <div className="stack" style={{ gap: 10 }}>
            <div className="row flex-wrap">
              <h2>Store Ratios</h2>
              <button
                type="button"
                className="chip"
                onClick={() => setShowAllRatios(!showAllRatios)}
              >
                {showAllRatios ? "Hide full ratio table" : "View all 16 ratios"}
              </button>
            </div>

            <div className="home-grid-3">
              {(
                [
                  [
                    "Gross Margin",
                    data.ratios.grossMarginPct,
                    "Gross Profit ÷ Net Sales × 100",
                  ],
                  [
                    "Net Margin",
                    data.ratios.netProfitMarginPct,
                    "Net Profit ÷ Net Sales × 100",
                  ],
                  [
                    "Operating Cost %",
                    data.ratios.operatingCostRatioPct,
                    "Operating Cost ÷ Net Sales × 100",
                  ],
                  [
                    "Udhaar Days (DSO)",
                    data.ratios.dsoDays,
                    "Ending Udhaar ÷ Udhaar Issued × Days in period",
                  ],
                  [
                    "Inventory Days (DIO)",
                    data.ratios.dioDays,
                    "Average Inventory ÷ COGS × Days in period",
                  ],
                  [
                    "Current Ratio",
                    data.ratios.currentRatio,
                    "Current Assets ÷ Current Liabilities",
                  ],
                ] as const
              ).map(([label, metric, formula]) => (
                <div className="ratio-card" key={label}>
                  <div className="row" style={{ gap: 6 }}>
                    <small>{label}</small>
                    <span title={formula} aria-label={`${label}: ${formula}`}>
                      <Info size={13} color="#76816d" />
                    </span>
                  </div>
                  <div className="ratio-val">{formatRatioValue(metric)}</div>
                  {ratioSubNote(metric) && (
                    <span className="meta-line">{ratioSubNote(metric)}</span>
                  )}
                </div>
              ))}
            </div>

            {showAllRatios && (
              <section>
                <div className="overflow-auto">
                  <table aria-label="All store ratios">
                    <thead>
                      <tr>
                        <th>Group</th>
                        <th>Ratio</th>
                        <th className="num-col">Value</th>
                        <th>Note</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(
                        [
                          ["Profitability", "COGS Ratio", data.ratios.cogsRatioPct],
                          [
                            "Profitability",
                            "Shrinkage Ratio",
                            data.ratios.shrinkageRatioPct,
                          ],
                          [
                            "Profitability",
                            "Break-Even Sales",
                            data.ratios.breakEvenSales,
                          ],
                          [
                            "Cash & Liquidity",
                            "Quick Ratio",
                            data.ratios.quickRatio,
                          ],
                          [
                            "Cash & Liquidity",
                            "Cash Realization %",
                            data.ratios.cashRealizationPct,
                          ],
                          [
                            "Working Capital Cycle",
                            "Inventory Turnover (Annual)",
                            data.ratios.inventoryTurnoverAnnualized,
                          ],
                          [
                            "Working Capital Cycle",
                            "Supplier Days (DPO)",
                            data.ratios.dpoDays,
                          ],
                          [
                            "Working Capital Cycle",
                            "Cash Conversion Cycle",
                            data.ratios.cashConversionCycleDays,
                          ],
                          [
                            "Counter Efficiency",
                            "Udhaar Share %",
                            data.ratios.udhaarSharePct,
                          ],
                          [
                            "Counter Efficiency",
                            "Average Bill Value",
                            data.ratios.avgBillValue,
                          ],
                        ] as const
                      ).map(([group, name, metric]) => (
                        <tr key={name}>
                          <td>
                            <small>{group}</small>
                          </td>
                          <td>{name}</td>
                          <td className="num-col">
                            <strong>{formatRatioValue(metric)}</strong>
                          </td>
                          <td>
                            <span className="meta-line">
                              {ratioSubNote(metric) || "OK"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>

          {/* Zone 4: Needs Attention */}
          <section aria-labelledby="needs-attention-heading">
            <h2 id="needs-attention-heading" className="mb-3">
              Needs Attention
            </h2>
            <div className="alert-list">
              <Link className="alert-row" to="/books">
                <span>Expected Drawer Cash</span>
                <strong>{formatInrString(data.pulse.expectedDrawerCash)}</strong>
              </Link>

              {data.alerts.pendingUdhaarCustomers > 0 && (
                <Link className="alert-row" to="/customers">
                  <span>
                    Pending Udhaar ({data.alerts.pendingUdhaarCustomers} customers)
                    {isPositive(data.alerts.overdueUdhaarTotal)
                      ? ` · ${formatInrString(data.alerts.overdueUdhaarTotal)} over 30 days`
                      : ""}
                  </span>
                  <strong className="text-err">
                    {formatInrString(data.alerts.pendingUdhaarTotal)}
                  </strong>
                </Link>
              )}

              {data.alerts.supplierPayableCount > 0 && (
                <Link className="alert-row" to="/suppliers">
                  <span>
                    Supplier Dues ({data.alerts.supplierPayableCount} suppliers)
                  </span>
                  <strong className="text-err">
                    {formatInrString(data.alerts.supplierPayableTotal)}
                  </strong>
                </Link>
              )}

              {data.alerts.lowStockCount > 0 && (
                <Link className="alert-row" to="/inventory">
                  <span>Low-stock items</span>
                  <strong>{data.alerts.lowStockCount} items</strong>
                </Link>
              )}

              {data.alerts.deadStockCount > 0 && (
                <Link className="alert-row" to="/inventory">
                  <span>
                    Dead stock (no sale in 60+ days · {data.alerts.deadStockCount}{" "}
                    items)
                  </span>
                  <strong>{formatInrString(data.alerts.deadStockValue)}</strong>
                </Link>
              )}

              {(data.alerts.unpricedSaleItemsCount > 0 ||
                data.alerts.unpricedStockCount > 0) && (
                <Link className="alert-row" to="/inventory">
                  <span>
                    Unpriced items ({data.alerts.unpricedStockCount} in stock ·{" "}
                    {data.alerts.unpricedSaleItemsCount} sold)
                  </span>
                  <strong>Update →</strong>
                </Link>
              )}

              {data.alerts.pendingUdhaarCustomers === 0 &&
                data.alerts.supplierPayableCount === 0 &&
                data.alerts.lowStockCount === 0 &&
                data.alerts.deadStockCount === 0 &&
                data.alerts.unpricedStockCount === 0 &&
                data.alerts.unpricedSaleItemsCount === 0 && (
                  <p className="helper-note">All clear today.</p>
                )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

export function ManagerHome({
  businessId,
  businessName,
}: {
  businessId: string;
  businessName: string;
}) {
  const opsQuery = useQuery({
    queryKey: ["dashboard-ops", businessId],
    queryFn: () => getDashboardOperations(businessId),
  });
  const data = opsQuery.data;

  return (
    <div className="stack">
      <div>
        <h2>Operations Home</h2>
        <small>{businessName} · Today&apos;s counter snapshot</small>
      </div>

      {opsQuery.isLoading ? (
        <section>Loading today&apos;s snapshot…</section>
      ) : opsQuery.isError || !data ? (
        <section className="alert alert-error">
          Could not load today&apos;s operations snapshot.
        </section>
      ) : (
        <>
          <div className="home-grid-4">
            <section className="kpi-card">
              <small>Today&apos;s Sales</small>
              <div className="kpi-value">{formatInrString(data.todayBilled)}</div>
              <div className="kpi-sub">
                Cash {formatInrString(data.paymentSplit.cash)} · UPI{" "}
                {formatInrString(data.paymentSplit.upi)} · Udhaar{" "}
                {formatInrString(data.paymentSplit.udhaar)}
              </div>
            </section>
            <section className="kpi-card">
              <small>Bills Count</small>
              <div className="kpi-value">{data.billCount}</div>
              <div className="kpi-sub">Completed today</div>
            </section>
            <section className="kpi-card">
              <small>Expected Drawer Cash</small>
              <div className="kpi-value">
                {formatInrString(data.expectedDrawerCash)}
              </div>
              <div className="kpi-sub">Cash in hand (1010)</div>
            </section>
            <section className="kpi-card">
              <small>Today&apos;s Expenses</small>
              <div className="kpi-value">
                {formatInrString(data.todayExpensesTotal)}
              </div>
              <div className="kpi-sub">Excludes voided</div>
            </section>
          </div>

          <section>
            <h2 className="mb-3">Needs Attention</h2>
            <div className="alert-list">
              <Link className="alert-row" to="/inventory">
                <span>Low-stock items</span>
                <strong>{data.lowStockCount} items</strong>
              </Link>
              <Link className="alert-row" to="/customers">
                <span>
                  Pending Udhaar ({data.pendingUdhaarCustomers} customers)
                </span>
                <strong>{formatInrString(data.pendingUdhaarTotal)}</strong>
              </Link>
              {data.supplierPayableCount > 0 && (
                <Link className="alert-row" to="/suppliers">
                  <span>Suppliers with pending dues</span>
                  <strong>{data.supplierPayableCount} suppliers</strong>
                </Link>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

export function StaffHome({
  businessId,
  businessName,
}: {
  businessId: string;
  businessName: string;
}) {
  const staffQuery = useQuery({
    queryKey: ["staff-home", businessId],
    queryFn: () => getStaffHome(businessId),
  });
  const data = staffQuery.data;

  return (
    <div className="stack">
      <section>
        <h2>My Bills Today</h2>
        <small>{businessName}</small>
        <div className="home-grid-2 mt-3">
          <div className="balance-card">
            <small>Bills created</small>
            <strong>{data?.myBillsTodayCount ?? 0}</strong>
          </div>
          <div className="balance-card">
            <small>Total billed</small>
            <strong>
              {formatInrString(data?.myBilledTodayTotal ?? "0.00")}
            </strong>
          </div>
        </div>
      </section>

      <div className="quick-actions-grid">
        <Link className="quick-action-card" to="/billing">
          <span>New Bill</span>
          <ArrowRight size={18} aria-hidden />
        </Link>
        <Link className="quick-action-card" to="/customers">
          <span>Customers</span>
          <ArrowRight size={18} aria-hidden />
        </Link>
        <Link className="quick-action-card" to="/expenses">
          <span>Daily Expenses</span>
          <ArrowRight size={18} aria-hidden />
        </Link>
        <Link className="quick-action-card" to="/inventory">
          <span>Stock Check</span>
          <ArrowRight size={18} aria-hidden />
        </Link>
      </div>
    </div>
  );
}
