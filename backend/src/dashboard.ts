import { Router, type RequestHandler } from "express";
import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { fail, send } from "./http.js";
import {
  computeBalanceSheetData,
  computeProfitAndLossData,
  defaultCurrentMonthIstRange,
  getAccountTotals,
  getCashFlowStatement,
} from "./accounting.js";
import {
  formatIstDateKey,
  formatIstDisplayDate,
  istDayStart,
  istWeekBucket,
  parseIstDateBound,
} from "./invoices.js";

const ZERO = new Prisma.Decimal(0);
const HUNDRED = new Prisma.Decimal(100);
const HALF_UP = Prisma.Decimal.ROUND_HALF_UP;
const DAY_MS = 86400000;

export interface RatioMetric {
  value: string | null;
  unit: "pct" | "ratio" | "days" | "currency";
  statusNote?: string;
  usesFallback?: boolean;
}

const homeQuery = z.strictObject({
  from: z.string().trim().max(40).optional(),
  to: z.string().trim().max(40).optional(),
  granularity: z.enum(["day", "week"]).optional(),
});

const opsQuery = z.strictObject({
  date: z.string().trim().max(40).optional(),
});

function decOrNull(
  raw: Prisma.Decimal,
  scale = 2,
): string {
  return raw.toDecimalPlaces(scale, HALF_UP).toFixed(scale);
}

function getAccountBal(
  list: Array<{ code: string; amount: string }>,
  code: string,
): Prisma.Decimal {
  const row = list.find((a) => a.code === code);
  return row ? new Prisma.Decimal(row.amount) : ZERO;
}

function countInclusiveIstDays(from: string, to: string): number {
  const s = parseIstDateBound(from, false);
  const e = parseIstDateBound(to, false);
  if (!s || !e) return 1;
  return Math.max(1, Math.round((e.getTime() - s.getTime()) / DAY_MS) + 1);
}

function listIstDateKeys(from: string, to: string): string[] {
  const start = parseIstDateBound(from, false);
  const end = parseIstDateBound(to, false);
  if (!start || !end) return [];
  const keys: string[] = [];
  for (let t = start.getTime(); t <= end.getTime(); t += DAY_MS) {
    keys.push(formatIstDateKey(new Date(t)));
  }
  return keys;
}

function shortDayLabel(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d) - 5.5 * 3600000);
  return formatIstDisplayDate(dt).slice(0, 6); // "19 Dec"
}

export function attachDashboardRoutes(
  router: Router,
  db: PrismaClient,
  owner: RequestHandler,
  manager: RequestHandler,
) {
  // --- OWNER Home Dashboard ---
  router.get("/:id/dashboard/home", owner, async (req, res) => {
    const query = homeQuery.parse(req.query);
    const businessId = res.locals.member.businessId as string;

    const defaults = defaultCurrentMonthIstRange();
    const from = query.from?.trim() || defaults.from;
    const to = query.to?.trim() || defaults.to;
    const startUtc = parseIstDateBound(from, false);
    const isToDay = /^\d{4}-\d{2}-\d{2}$/.test(to);
    const endUtc = parseIstDateBound(to, isToDay);
    if (!startUtc || !endUtc) {
      return fail(res, 400, "INVALID_INPUT", "Invalid date range.");
    }
    if (
      endUtc.getTime() < startUtc.getTime() ||
      (isToDay && endUtc.getTime() <= startUtc.getTime())
    ) {
      return fail(
        res,
        400,
        "INVALID_INPUT",
        "End date must be on or after start date.",
      );
    }

    const fromKey = /^\d{4}-\d{2}-\d{2}$/.test(from)
      ? from
      : formatIstDateKey(startUtc);
    const toKey = isToDay ? to : formatIstDateKey(endUtc);
    const daysInPeriod = countInclusiveIstDays(fromKey, toKey);
    const granularity: "day" | "week" =
      query.granularity ?? (daysInPeriod <= 31 ? "day" : "week");

    const periodFilter: Prisma.DateTimeFilter = isToDay
      ? { gte: startUtc, lt: endUtc }
      : { gte: startUtc, lte: endUtc };
    const closingFilter: Prisma.DateTimeFilter = isToDay
      ? { lt: endUtc }
      : { lte: endUtc };
    const openingFilter: Prisma.DateTimeFilter = { lt: startUtc };

    const todayStart = istDayStart();
    const overdueCutoff = new Date(todayStart.getTime() - 30 * DAY_MS);
    const deadStockCutoff = new Date(todayStart.getTime() - 60 * DAY_MS);

    const [
      cfResult,
      pnl,
      closingBs,
      openingTotals,
      bills,
      creditPurchasesAgg,
      allCustomersDue,
      overdueBillsAgg,
      suppliersDue,
      products,
      recentSaleMovements,
      periodEntries,
    ] = await Promise.all([
      getCashFlowStatement(db, businessId, fromKey, toKey),
      computeProfitAndLossData(db, businessId, periodFilter),
      computeBalanceSheetData(db, businessId, closingFilter),
      getAccountTotals(db, businessId, openingFilter),
      db.bill.findMany({
        where: { businessId, status: "COMPLETED", createdAt: periodFilter },
        include: { payments: { select: { method: true, amount: true } } },
      }),
      db.purchasePayment.aggregate({
        where: {
          method: "CREDIT",
          purchase: {
            businessId,
            status: "COMPLETED",
            purchaseDate: periodFilter,
          },
        },
        _sum: { amount: true },
      }),
      db.customer.findMany({
        where: { businessId, isActive: true, currentBalance: { gt: ZERO } },
        select: { currentBalance: true },
      }),
      db.bill.aggregate({
        where: {
          businessId,
          status: "COMPLETED",
          amountDue: { gt: ZERO },
          createdAt: { lt: overdueCutoff },
        },
        _sum: { amountDue: true },
      }),
      db.supplier.findMany({
        where: { businessId, isActive: true, currentPayable: { gt: ZERO } },
        select: { currentPayable: true },
      }),
      db.storeProduct.findMany({
        where: { businessId, isActive: true },
        select: {
          id: true,
          currentQty: true,
          lowStockThreshold: true,
          avgUnitCost: true,
          lastPurchasePrice: true,
        },
      }),
      db.stockMovement.findMany({
        where: {
          businessId,
          reason: "SALE",
          createdAt: { gte: deadStockCutoff },
        },
        select: { storeProductId: true },
        distinct: ["storeProductId"],
      }),
      db.journalEntry.findMany({
        where: { businessId, entryDate: periodFilter },
        select: {
          entryDate: true,
          lines: {
            select: {
              debit: true,
              credit: true,
              account: { select: { code: true, type: true } },
            },
          },
        },
      }),
    ]);

    if (cfResult.error || !cfResult.data) {
      return fail(res, 400, "INVALID_INPUT", cfResult.error ?? "Invalid range.");
    }
    const { operatingByDay, ...cashFlow } = cfResult.data;

    // Payment split & billed totals
    let totalBilled = ZERO;
    let cashTotal = ZERO;
    let upiTotal = ZERO;
    let debitCardTotal = ZERO;
    let creditCardTotal = ZERO;
    let udhaarIssued = ZERO;
    for (const b of bills) {
      totalBilled = totalBilled.plus(b.grandTotal);
      for (const p of b.payments) {
        if (p.method === "CASH") cashTotal = cashTotal.plus(p.amount);
        else if (p.method === "UPI") upiTotal = upiTotal.plus(p.amount);
        else if (p.method === "DEBIT_CARD") {
          debitCardTotal = debitCardTotal.plus(p.amount);
        } else if (p.method === "CREDIT_CARD") {
          creditCardTotal = creditCardTotal.plus(p.amount);
        } else if (p.method === "UDHAAR") {
          udhaarIssued = udhaarIssued.plus(p.amount);
        }
      }
    }
    const billCount = bills.length;
    const creditPurchases = creditPurchasesAgg._sum.amount ?? ZERO;

    // Key Decimal values from shared P&L / BS / Cash Flow
    const netSales = new Prisma.Decimal(pnl.netSales);
    const totalRevenue = new Prisma.Decimal(pnl.revenue);
    const cogs = new Prisma.Decimal(pnl.cogs);
    const grossProfit = new Prisma.Decimal(pnl.grossProfit);
    const operatingCost = new Prisma.Decimal(pnl.totalOperatingExpenses);
    const netProfit = new Prisma.Decimal(pnl.netProfit);

    const cashAndDigitalSales = new Prisma.Decimal(
      cashFlow.operating.cashAndDigitalSales,
    );
    const udhaarCollected = new Prisma.Decimal(cashFlow.operating.udhaarCollected);

    const invAcc = openingTotals.accounts.find((a) => a.code === "1200");
    const invTot = invAcc ? openingTotals.totals.get(invAcc.id) : undefined;
    const openingInventory = invTot ? invTot.debit.minus(invTot.credit) : ZERO;
    const closingInventory = getAccountBal(closingBs.assets, "1200");

    const endingAR = getAccountBal(closingBs.assets, "1100");
    const endingAP = getAccountBal(closingBs.liabilities, "2010");
    const totalAssets = new Prisma.Decimal(closingBs.totalAssets);
    const totalLiabilities = new Prisma.Decimal(closingBs.totalLiabilities);
    const quickAssets = getAccountBal(closingBs.assets, "1010")
      .plus(getAccountBal(closingBs.assets, "1020"))
      .plus(endingAR);

    const daysDec = new Prisma.Decimal(daysInPeriod);

    let avgInventory = openingInventory.plus(closingInventory).div(2);
    let dioUsesFallback = false;
    if (openingInventory.isZero() && closingInventory.gt(ZERO)) {
      avgInventory = closingInventory;
      dioUsesFallback = true;
    }

    // --- Ratios (NEVER NaN or Infinity!) ---
    const grossMarginPct: RatioMetric = netSales.gt(ZERO)
      ? {
          value: decOrNull(grossProfit.mul(HUNDRED).div(netSales), 2),
          unit: "pct",
        }
      : { value: null, unit: "pct", statusNote: "NO_SALES" };

    const netProfitMarginPct: RatioMetric = netSales.gt(ZERO)
      ? {
          value: decOrNull(netProfit.mul(HUNDRED).div(netSales), 2),
          unit: "pct",
        }
      : { value: null, unit: "pct", statusNote: "NO_SALES" };

    const operatingCostRatioPct: RatioMetric = netSales.gt(ZERO)
      ? {
          value: decOrNull(operatingCost.mul(HUNDRED).div(netSales), 2),
          unit: "pct",
        }
      : { value: null, unit: "pct", statusNote: "NO_SALES" };

    const dsoDays: RatioMetric = udhaarIssued.gt(ZERO)
      ? {
          value: decOrNull(endingAR.div(udhaarIssued).mul(daysDec), 1),
          unit: "days",
        }
      : { value: null, unit: "days", statusNote: "NO_CREDIT_SALES" };

    const dioDays: RatioMetric = cogs.gt(ZERO)
      ? {
          value: decOrNull(avgInventory.div(cogs).mul(daysDec), 1),
          unit: "days",
          ...(dioUsesFallback ? { usesFallback: true } : {}),
        }
      : { value: null, unit: "days", statusNote: "NO_COGS" };

    const currentRatio: RatioMetric = totalLiabilities.gt(ZERO)
      ? {
          value: decOrNull(totalAssets.div(totalLiabilities), 2),
          unit: "ratio",
        }
      : { value: null, unit: "ratio", statusNote: "NO_LIABILITIES" };

    const quickRatio: RatioMetric = totalLiabilities.gt(ZERO)
      ? {
          value: decOrNull(quickAssets.div(totalLiabilities), 2),
          unit: "ratio",
        }
      : { value: null, unit: "ratio", statusNote: "NO_LIABILITIES" };

    const cogsRatioPct: RatioMetric = netSales.gt(ZERO)
      ? { value: decOrNull(cogs.mul(HUNDRED).div(netSales), 2), unit: "pct" }
      : { value: null, unit: "pct", statusNote: "NO_SALES" };

    const stockLossDec = new Prisma.Decimal(pnl.stockLoss);
    const shrinkageRatioPct: RatioMetric = netSales.gt(ZERO)
      ? {
          value: decOrNull(stockLossDec.mul(HUNDRED).div(netSales), 2),
          unit: "pct",
        }
      : { value: null, unit: "pct", statusNote: "NO_SALES" };

    const cashRealizationPct: RatioMetric = totalBilled.gt(ZERO)
      ? {
          value: decOrNull(
            cashAndDigitalSales.plus(udhaarCollected).mul(HUNDRED).div(totalBilled),
            2,
          ),
          unit: "pct",
        }
      : { value: null, unit: "pct", statusNote: "NO_SALES" };

    const inventoryTurnoverAnnualized: RatioMetric =
      daysInPeriod < 7
        ? { value: null, unit: "ratio", statusNote: "INSUFFICIENT_HISTORY" }
        : !cogs.gt(ZERO)
          ? { value: null, unit: "ratio", statusNote: "NO_COGS" }
          : !avgInventory.gt(ZERO)
            ? { value: null, unit: "ratio", statusNote: "NO_INVENTORY" }
            : {
                value: decOrNull(
                  cogs.mul(365).div(daysDec).div(avgInventory),
                  2,
                ),
                unit: "ratio",
                ...(dioUsesFallback ? { usesFallback: true } : {}),
              };

    const dpoDays: RatioMetric = creditPurchases.gt(ZERO)
      ? {
          value: decOrNull(endingAP.div(creditPurchases).mul(daysDec), 1),
          unit: "days",
        }
      : { value: null, unit: "days", statusNote: "NO_CREDIT_PURCHASES" };

    const cashConversionCycleDays: RatioMetric =
      dioDays.value !== null && dsoDays.value !== null && dpoDays.value !== null
        ? {
            value: decOrNull(
              new Prisma.Decimal(dioDays.value)
                .plus(dsoDays.value)
                .minus(dpoDays.value),
              1,
            ),
            unit: "days",
          }
        : { value: null, unit: "days", statusNote: "MISSING_COMPONENT" };

    const breakEvenSales: RatioMetric = !netSales.gt(ZERO)
      ? { value: null, unit: "currency", statusNote: "NO_SALES" }
      : !grossProfit.gt(ZERO)
        ? { value: null, unit: "currency", statusNote: "NO_GROSS_MARGIN" }
        : {
            value: decOrNull(
              operatingCost.div(grossProfit.div(netSales)),
              2,
            ),
            unit: "currency",
          };

    const udhaarSharePct: RatioMetric = totalBilled.gt(ZERO)
      ? {
          value: decOrNull(udhaarIssued.mul(HUNDRED).div(totalBilled), 2),
          unit: "pct",
        }
      : { value: null, unit: "pct", statusNote: "NO_SALES" };

    const avgBillValue: RatioMetric =
      billCount > 0
        ? {
            value: decOrNull(totalBilled.div(billCount), 2),
            unit: "currency",
          }
        : { value: null, unit: "currency", statusNote: "NO_BILLS" };

    // --- Operating Cost Breakdown ---
    const operatingCostBreakdown = pnl.operatingExpenses
      .map((item) => {
        const amt = new Prisma.Decimal(item.amount);
        return {
          code: item.code,
          name: item.name,
          amount: amt.toFixed(2),
          pctOfOpex: operatingCost.gt(ZERO)
            ? decOrNull(amt.mul(HUNDRED).div(operatingCost), 1)
            : "0.0",
          pctOfNetSales: netSales.gt(ZERO)
            ? decOrNull(amt.mul(HUNDRED).div(netSales), 1)
            : null,
        };
      })
      .sort((a, b) => new Prisma.Decimal(b.amount).cmp(a.amount));

    // --- Trend Series (IST day or week buckets) ---
    type TrendBucket = {
      dateKey: string;
      label: string;
      netSales: Prisma.Decimal;
      cogsAndOpex: Prisma.Decimal;
      otherIncome: Prisma.Decimal;
      operatingCashFlow: Prisma.Decimal;
    };
    const buckets = new Map<string, TrendBucket>();
    const ensureBucket = (key: string, label: string) => {
      let b = buckets.get(key);
      if (!b) {
        b = {
          dateKey: key,
          label,
          netSales: ZERO,
          cogsAndOpex: ZERO,
          otherIncome: ZERO,
          operatingCashFlow: ZERO,
        };
        buckets.set(key, b);
      }
      return b;
    };

    if (granularity === "day" && daysInPeriod <= 31) {
      for (const dk of listIstDateKeys(fromKey, toKey)) {
        ensureBucket(dk, shortDayLabel(dk));
      }
    }

    const bucketForDate = (d: Date) => {
      if (granularity === "week") {
        const w = istWeekBucket(d);
        return ensureBucket(w.key, w.label.replace("Week of ", ""));
      }
      const dk = formatIstDateKey(d);
      return ensureBucket(dk, shortDayLabel(dk));
    };

    for (const e of periodEntries) {
      const b = bucketForDate(e.entryDate);
      for (const l of e.lines) {
        if (l.account.code === "4010") {
          b.netSales = b.netSales.plus(l.credit.minus(l.debit));
        } else if (l.account.type === "INCOME") {
          b.otherIncome = b.otherIncome.plus(l.credit.minus(l.debit));
        } else if (l.account.type === "EXPENSE") {
          b.cogsAndOpex = b.cogsAndOpex.plus(l.debit.minus(l.credit));
        }
      }
    }
    for (const [dk, delta] of operatingByDay.entries()) {
      const d = parseIstDateBound(dk, false);
      if (!d) continue;
      const b = bucketForDate(d);
      b.operatingCashFlow = b.operatingCashFlow.plus(delta);
    }

    const trend = Array.from(buckets.values())
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
      .map((b) => ({
        dateKey: b.dateKey,
        label: b.label,
        netSales: b.netSales.toFixed(2),
        cogsAndOpex: b.cogsAndOpex.toFixed(2),
        netProfit: b.netSales
          .plus(b.otherIncome)
          .minus(b.cogsAndOpex)
          .toFixed(2),
        operatingCashFlow: b.operatingCashFlow.toFixed(2),
      }));

    // --- Needs Attention Alerts ---
    const pendingUdhaarTotal = allCustomersDue.reduce(
      (acc, c) => acc.plus(c.currentBalance),
      ZERO,
    );
    const overdueUdhaarTotal = overdueBillsAgg._sum.amountDue ?? ZERO;
    const supplierPayableTotal = suppliersDue.reduce(
      (acc, s) => acc.plus(s.currentPayable),
      ZERO,
    );

    const activeSoldIds = new Set(
      recentSaleMovements.map((m) => m.storeProductId),
    );
    let lowStockCount = 0;
    let deadStockCount = 0;
    let deadStockValue = ZERO;
    let unpricedStockCount = 0;

    for (const p of products) {
      if (
        p.lowStockThreshold !== null &&
        p.currentQty.lte(p.lowStockThreshold)
      ) {
        lowStockCount++;
      }
      const unitCost = p.avgUnitCost ?? p.lastPurchasePrice;
      if (p.currentQty.gt(ZERO)) {
        if (!unitCost || !unitCost.gt(ZERO)) {
          unpricedStockCount++;
        }
        if (!activeSoldIds.has(p.id)) {
          deadStockCount++;
          if (unitCost && unitCost.gt(ZERO)) {
            deadStockValue = deadStockValue.plus(
              p.currentQty.mul(unitCost).toDecimalPlaces(2, HALF_UP),
            );
          }
        }
      }
    }

    send(res, {
      range: { from: fromKey, to: toKey, daysInPeriod, granularity },
      pulse: {
        netSales: pnl.netSales,
        totalRevenue: totalRevenue.toFixed(2),
        totalBilled: totalBilled.toFixed(2),
        billCount,
        paymentSplit: {
          cash: cashTotal.toFixed(2),
          upi: upiTotal.toFixed(2),
          debitCard: debitCardTotal.toFixed(2),
          creditCard: creditCardTotal.toFixed(2),
          udhaar: udhaarIssued.toFixed(2),
        },
        cogs: pnl.cogs,
        grossProfit: pnl.grossProfit,
        operatingCost: pnl.totalOperatingExpenses,
        operatingExpensesOnly: pnl.operatingExpensesOnly,
        stockLoss: pnl.stockLoss,
        netProfit: pnl.netProfit,
        netCashFlow: cashFlow.netCashChange,
        operatingCashFlow: cashFlow.operating.netOperatingCashFlow,
        expectedDrawerCash: cashFlow.expectedDrawerCash,
        bankDigitalBalance: cashFlow.closingBankCash,
      },
      profitAndLoss: {
        netSales: pnl.netSales,
        otherIncome: pnl.otherIncome,
        revenue: pnl.revenue,
        cogs: pnl.cogs,
        grossProfit: pnl.grossProfit,
        operatingCost: pnl.totalOperatingExpenses,
        operatingExpensesOnly: pnl.operatingExpensesOnly,
        stockLoss: pnl.stockLoss,
        netProfit: pnl.netProfit,
        unpricedSaleItemsCount: pnl.unpricedSaleItemsCount,
      },
      cashFlow,
      operatingCostBreakdown,
      trend,
      ratios: {
        grossMarginPct,
        netProfitMarginPct,
        operatingCostRatioPct,
        dsoDays,
        dioDays,
        currentRatio,
        quickRatio,
        cogsRatioPct,
        shrinkageRatioPct,
        cashRealizationPct,
        inventoryTurnoverAnnualized,
        dpoDays,
        cashConversionCycleDays,
        breakEvenSales,
        udhaarSharePct,
        avgBillValue,
      },
      balanceSheetHealthy: {
        isBalanced: closingBs.isBalanced,
        balanceDiff: closingBs.balanceDiff,
        unpricedSaleItemsCount: closingBs.unpricedSaleItemsCount,
      },
      alerts: {
        pendingUdhaarTotal: pendingUdhaarTotal.toFixed(2),
        pendingUdhaarCustomers: allCustomersDue.length,
        overdueUdhaarTotal: overdueUdhaarTotal.toFixed(2),
        supplierPayableTotal: supplierPayableTotal.toFixed(2),
        supplierPayableCount: suppliersDue.length,
        lowStockCount,
        deadStockCount,
        deadStockValue: deadStockValue.toFixed(2),
        unpricedSaleItemsCount: pnl.unpricedSaleItemsCount,
        unpricedStockCount,
      },
    });
  });

  // --- MANAGER Operational Dashboard (NO profit, COGS, margins, ratios, or equity!) ---
  router.get("/:id/dashboard/operations", manager, async (req, res) => {
    const query = opsQuery.parse(req.query);
    const businessId = res.locals.member.businessId as string;

    const dateStr = query.date?.trim() || formatIstDateKey(new Date());
    const startUtc = parseIstDateBound(dateStr, false);
    const endUtc = parseIstDateBound(dateStr, true);
    if (!startUtc || !endUtc) {
      return fail(res, 400, "INVALID_INPUT", "Invalid date.");
    }
    const dayFilter: Prisma.DateTimeFilter = { gte: startUtc, lt: endUtc };

    const [
      bills,
      expensesAgg,
      drawerLines,
      products,
      customersDue,
      suppliersCount,
    ] = await Promise.all([
      db.bill.findMany({
        where: { businessId, status: "COMPLETED", createdAt: dayFilter },
        include: { payments: { select: { method: true, amount: true } } },
      }),
      db.expense.aggregate({
        where: { businessId, isVoided: false, incurredAt: dayFilter },
        _sum: { amount: true },
      }),
      db.journalLine.findMany({
        where: {
          journalEntry: { businessId, entryDate: { lt: endUtc } },
          account: { code: "1010" },
        },
        select: { debit: true, credit: true },
      }),
      db.storeProduct.findMany({
        where: { businessId, isActive: true },
        select: { currentQty: true, lowStockThreshold: true },
      }),
      db.customer.findMany({
        where: { businessId, isActive: true, currentBalance: { gt: ZERO } },
        select: { currentBalance: true },
      }),
      db.supplier.count({
        where: { businessId, isActive: true, currentPayable: { gt: ZERO } },
      }),
    ]);

    let todayBilled = ZERO;
    let cash = ZERO;
    let upi = ZERO;
    let debitCard = ZERO;
    let creditCard = ZERO;
    let udhaar = ZERO;
    for (const b of bills) {
      todayBilled = todayBilled.plus(b.grandTotal);
      for (const p of b.payments) {
        if (p.method === "CASH") cash = cash.plus(p.amount);
        else if (p.method === "UPI") upi = upi.plus(p.amount);
        else if (p.method === "DEBIT_CARD") debitCard = debitCard.plus(p.amount);
        else if (p.method === "CREDIT_CARD") {
          creditCard = creditCard.plus(p.amount);
        } else if (p.method === "UDHAAR") udhaar = udhaar.plus(p.amount);
      }
    }

    const expectedDrawerCash = drawerLines.reduce(
      (acc, l) => acc.plus(l.debit.minus(l.credit)),
      ZERO,
    );
    const lowStockCount = products.filter(
      (p) => p.lowStockThreshold !== null && p.currentQty.lte(p.lowStockThreshold),
    ).length;
    const pendingUdhaarTotal = customersDue.reduce(
      (acc, c) => acc.plus(c.currentBalance),
      ZERO,
    );

    send(res, {
      date: dateStr,
      todayBilled: todayBilled.toFixed(2),
      billCount: bills.length,
      paymentSplit: {
        cash: cash.toFixed(2),
        upi: upi.toFixed(2),
        debitCard: debitCard.toFixed(2),
        creditCard: creditCard.toFixed(2),
        udhaar: udhaar.toFixed(2),
      },
      expectedDrawerCash: expectedDrawerCash.toFixed(2),
      todayExpensesTotal: (expensesAgg._sum.amount ?? ZERO).toFixed(2),
      lowStockCount,
      pendingUdhaarTotal: pendingUdhaarTotal.toFixed(2),
      pendingUdhaarCustomers: customersDue.length,
      supplierPayableCount: suppliersCount,
    });
  });

  // --- EMPLOYEE Staff Home (strictly own bills today + optional low-stock count) ---
  router.get("/:id/dashboard/staff-home", async (_req, res) => {
    const businessId = res.locals.member.businessId as string;
    const actorId = res.locals.userId as string;
    const start = istDayStart();
    const end = new Date(start.getTime() + DAY_MS);

    const [agg, products] = await Promise.all([
      db.bill.aggregate({
        where: {
          businessId,
          status: "COMPLETED",
          createdByUserId: actorId,
          createdAt: { gte: start, lt: end },
        },
        _count: { id: true },
        _sum: { grandTotal: true },
      }),
      db.storeProduct.findMany({
        where: { businessId, isActive: true },
        select: { currentQty: true, lowStockThreshold: true },
      }),
    ]);

    const lowStockCount = products.filter(
      (p) => p.lowStockThreshold !== null && p.currentQty.lte(p.lowStockThreshold),
    ).length;

    send(res, {
      myBillsTodayCount: agg._count.id,
      myBilledTodayTotal: (agg._sum.grandTotal ?? ZERO).toFixed(2),
      lowStockCount,
    });
  });
}
