import { Router, type RequestHandler } from "express";
import {
  Prisma,
  type AccountType,
  type ExpenseCategory,
  type JournalSourceType,
  type PrismaClient,
} from "@prisma/client";
import { z } from "zod";
import { fail, send } from "./http.js";
import {
  buildIstRangeFilter,
  formatIstDateKey,
  parseIstDateBound,
} from "./invoices.js";

const ZERO = new Prisma.Decimal(0);
const HALF_UP = Prisma.Decimal.ROUND_HALF_UP;

export const DEFAULT_ACCOUNTS: Array<{
  code: string;
  name: string;
  type: AccountType;
}> = [
  // Assets
  { code: "1010", name: "Cash in Hand", type: "ASSET" },
  { code: "1020", name: "Bank / Digital (UPI & Cards)", type: "ASSET" },
  { code: "1100", name: "Customer Udhaar (AR)", type: "ASSET" },
  { code: "1200", name: "Inventory Stock", type: "ASSET" },
  { code: "1300", name: "Input GST Receivable", type: "ASSET" },
  { code: "1400", name: "Staff Advances", type: "ASSET" },
  // Liabilities
  { code: "2010", name: "Supplier Payables (AP)", type: "LIABILITY" },
  { code: "2100", name: "Output GST Payable", type: "LIABILITY" },
  // Equity
  { code: "3010", name: "Owner's Capital", type: "EQUITY" },
  { code: "3020", name: "Owner's Drawings", type: "EQUITY" },
  // Income
  { code: "4010", name: "Sales Revenue", type: "INCOME" },
  { code: "4020", name: "Inventory Gain / Other Income", type: "INCOME" },
  // Expenses
  { code: "5010", name: "Cost of Goods Sold (COGS)", type: "EXPENSE" },
  { code: "5020", name: "Stock Loss & Shrinkage", type: "EXPENSE" },
  { code: "5110", name: "Tea & Snacks", type: "EXPENSE" },
  { code: "5120", name: "Utilities", type: "EXPENSE" },
  { code: "5130", name: "Delivery & Transport", type: "EXPENSE" },
  { code: "5140", name: "Shop Supplies", type: "EXPENSE" },
  { code: "5150", name: "Maintenance & Repairs", type: "EXPENSE" },
  { code: "5190", name: "Other Expenses", type: "EXPENSE" },
];

export type TxOrDb = Prisma.TransactionClient | PrismaClient;

export async function ensureDefaultAccounts(tx: TxOrDb, businessId: string) {
  await tx.ledgerAccount.createMany({
    data: DEFAULT_ACCOUNTS.map((a) => ({
      businessId,
      code: a.code,
      name: a.name,
      type: a.type,
      isSystem: true,
    })),
    skipDuplicates: true,
  });
  const rows = await tx.ledgerAccount.findMany({ where: { businessId } });
  return new Map(rows.map((r) => [r.code, r]));
}

export function mapPaymentMethodToAccountCode(method: string): string {
  if (method === "CASH") return "1010";
  if (method === "UDHAAR") return "1100";
  if (method === "CREDIT") return "2010";
  return "1020"; // UPI, DEBIT_CARD, CREDIT_CARD
}

export function mapExpenseCategoryToAccountCode(
  category: ExpenseCategory,
): string {
  switch (category) {
    case "STAFF_ADVANCE":
      return "1400"; // Asset receivable, NOT expense!
    case "TEA_SNACKS":
      return "5110";
    case "UTILITIES":
      return "5120";
    case "DELIVERY":
      return "5130";
    case "SUPPLIES":
      return "5140";
    case "MAINTENANCE":
      return "5150";
    case "OTHER":
      return "5190";
  }
}

export function computeWeightedAvgCost(
  currentQty: Prisma.Decimal,
  currentAvgCost: Prisma.Decimal | null,
  addedQty: Prisma.Decimal,
  addedLandedUnitCost: Prisma.Decimal,
): Prisma.Decimal {
  if (currentQty.lte(ZERO) || currentAvgCost === null) {
    return addedLandedUnitCost.toDecimalPlaces(4, HALF_UP);
  }
  const totalQty = currentQty.plus(addedQty);
  if (totalQty.lte(ZERO)) {
    return addedLandedUnitCost.toDecimalPlaces(4, HALF_UP);
  }
  return currentQty
    .mul(currentAvgCost)
    .plus(addedQty.mul(addedLandedUnitCost))
    .div(totalQty)
    .toDecimalPlaces(4, HALF_UP);
}

export interface JournalLineInput {
  accountCode: string;
  debit?: Prisma.Decimal | string | number;
  credit?: Prisma.Decimal | string | number;
  memo?: string | null;
}

function toDec(v: Prisma.Decimal | string | number | undefined): Prisma.Decimal {
  if (v === undefined) return ZERO;
  return v instanceof Prisma.Decimal ? v : new Prisma.Decimal(v);
}

export async function postJournalEntry(
  tx: TxOrDb,
  params: {
    businessId: string;
    entryDate: Date;
    sourceType: JournalSourceType;
    sourceId?: string | null;
    description: string;
    createdByUserId: string;
    reversalOfId?: string | null;
    lines: JournalLineInput[];
  },
) {
  const accountMap = await ensureDefaultAccounts(tx, params.businessId);
  const cleaned: Array<{
    accountId: string;
    debit: Prisma.Decimal;
    credit: Prisma.Decimal;
    memo: string | null;
  }> = [];

  let totalDebit = ZERO;
  let totalCredit = ZERO;

  for (const line of params.lines) {
    const debit = toDec(line.debit).toDecimalPlaces(2, HALF_UP);
    const credit = toDec(line.credit).toDecimalPlaces(2, HALF_UP);
    if (debit.isNegative() || credit.isNegative()) {
      throw new Error("Journal line amounts cannot be negative.");
    }
    if (debit.gt(ZERO) && credit.gt(ZERO)) {
      throw new Error("Journal line cannot have both debit and credit.");
    }
    if (debit.isZero() && credit.isZero()) {
      continue; // Strip pure zero lines
    }
    const account = accountMap.get(line.accountCode);
    if (!account) {
      throw new Error(`Unknown ledger account code: ${line.accountCode}`);
    }
    totalDebit = totalDebit.plus(debit);
    totalCredit = totalCredit.plus(credit);
    cleaned.push({
      accountId: account.id,
      debit,
      credit,
      memo: line.memo ?? null,
    });
  }

  if (cleaned.length < 2 || totalDebit.isZero()) {
    throw new Error("Journal entry must contain non-zero balanced lines.");
  }
  if (!totalDebit.equals(totalCredit)) {
    throw new Error(
      `Unbalanced journal entry: debits (${totalDebit.toFixed(2)}) != credits (${totalCredit.toFixed(2)})`,
    );
  }

  return tx.journalEntry.create({
    data: {
      businessId: params.businessId,
      entryDate: params.entryDate,
      sourceType: params.sourceType,
      sourceId: params.sourceId ?? null,
      description: params.description,
      reversalOfId: params.reversalOfId ?? null,
      createdByUserId: params.createdByUserId,
      lines: { create: cleaned },
    },
    include: {
      lines: {
        include: {
          account: { select: { code: true, name: true, type: true } },
        },
      },
      createdBy: { select: { id: true, name: true } },
    },
  });
}

export async function reverseJournalEntry(
  tx: TxOrDb,
  params: {
    businessId: string;
    journalEntryId: string;
    sourceType?: JournalSourceType;
    sourceId?: string | null;
    reason: string;
    createdByUserId: string;
    entryDate?: Date;
  },
) {
  const original = await tx.journalEntry.findFirst({
    where: { id: params.journalEntryId, businessId: params.businessId },
    include: { lines: { include: { account: { select: { code: true } } } } },
  });
  if (!original) {
    throw new Error("Original journal entry not found for reversal.");
  }
  return postJournalEntry(tx, {
    businessId: params.businessId,
    entryDate: params.entryDate ?? new Date(),
    sourceType: params.sourceType ?? "REVERSAL",
    sourceId: params.sourceId ?? original.sourceId,
    description: params.reason,
    reversalOfId: original.id,
    createdByUserId: params.createdByUserId,
    lines: original.lines.map((l) => ({
      accountCode: l.account.code,
      debit: l.credit,
      credit: l.debit,
      memo: l.memo ? `Reversal: ${l.memo}` : "Reversal",
    })),
  });
}

function moneyPos() {
  return z.union([z.string(), z.number()]).transform((v, ctx) => {
    const s =
      typeof v === "number" ? (Number.isFinite(v) ? String(v) : "") : v.trim();
    if (!/^\d+(\.\d{1,2})?$/.test(s)) {
      ctx.addIssue({ code: "custom", message: "Invalid amount" });
      return z.NEVER;
    }
    const d = new Prisma.Decimal(s);
    if (!d.greaterThan(0)) {
      ctx.addIssue({ code: "custom", message: "Amount must be positive" });
      return z.NEVER;
    }
    return d;
  });
}

function moneyNonNeg() {
  return z.union([z.string(), z.number()]).transform((v, ctx) => {
    const s =
      typeof v === "number" ? (Number.isFinite(v) ? String(v) : "") : v.trim();
    if (!/^\d+(\.\d{1,2})?$/.test(s)) {
      ctx.addIssue({ code: "custom", message: "Invalid amount" });
      return z.NEVER;
    }
    return new Prisma.Decimal(s);
  });
}

const optionalEntryDate = z
  .string()
  .trim()
  .transform((s, ctx) => {
    if (!s) return new Date();
    const parsed = parseIstDateBound(s, false);
    if (!parsed) {
      ctx.addIssue({ code: "custom", message: "Invalid date" });
      return z.NEVER;
    }
    return parsed;
  })
  .optional();

const manualEntrySchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("OWNER_CAPITAL"),
    account: z.enum(["CASH", "BANK"]).default("CASH"),
    amount: moneyPos(),
    entryDate: optionalEntryDate,
    description: z.string().trim().max(300).optional(),
  }),
  z.strictObject({
    type: z.literal("OWNER_DRAWING"),
    account: z.enum(["CASH", "BANK"]).default("CASH"),
    amount: moneyPos(),
    entryDate: optionalEntryDate,
    description: z.string().trim().max(300).optional(),
  }),
  z.strictObject({
    type: z.literal("TRANSFER"),
    fromAccount: z.enum(["CASH", "BANK"]),
    toAccount: z.enum(["CASH", "BANK"]),
    amount: moneyPos(),
    entryDate: optionalEntryDate,
    description: z.string().trim().max(300).optional(),
  }),
  z.strictObject({
    type: z.literal("TAX_PAYMENT"),
    account: z.enum(["CASH", "BANK"]).default("BANK"),
    cashPaid: moneyNonNeg().default(ZERO),
    inputGstOffset: moneyNonNeg().default(ZERO),
    entryDate: optionalEntryDate,
    description: z.string().trim().max(300).optional(),
  }),
  z.strictObject({
    type: z.literal("OPENING_BALANCE"),
    cash: moneyNonNeg().default(ZERO),
    bank: moneyNonNeg().default(ZERO),
    ar: moneyNonNeg().default(ZERO),
    stock: moneyNonNeg().default(ZERO),
    ap: moneyNonNeg().default(ZERO),
    entryDate: optionalEntryDate,
    description: z.string().trim().max(300).optional(),
  }),
]);

const settingsPatchSchema = z.strictObject({
  isGstRegistered: z.boolean(),
  confirmOverride: z.boolean().optional(),
});

const dateRangeQuery = z.strictObject({
  from: z.string().trim().max(40).optional(),
  to: z.string().trim().max(40).optional(),
});

const asOfQuery = z.strictObject({
  asOf: z.string().trim().max(40).optional(),
});

const journalQuery = z.strictObject({
  from: z.string().trim().max(40).optional(),
  to: z.string().trim().max(40).optional(),
  sourceType: z
    .enum([
      "OPENING_BALANCE",
      "PURCHASE",
      "SUPPLIER_PAYMENT",
      "SALE",
      "COGS",
      "CUSTOMER_PAYMENT",
      "EXPENSE",
      "EXPENSE_VOID",
      "STOCK_ADJUSTMENT",
      "OWNER_CAPITAL",
      "OWNER_DRAWING",
      "TRANSFER",
      "TAX_PAYMENT",
      "REVERSAL",
    ])
    .optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(40),
});

export async function getAccountTotals(
  db: PrismaClient,
  businessId: string,
  dateFilter?: Prisma.DateTimeFilter,
) {
  const accounts = await db.ledgerAccount.findMany({
    where: { businessId },
    orderBy: { code: "asc" },
  });
  const lines = await db.journalLine.findMany({
    where: {
      journalEntry: {
        businessId,
        ...(dateFilter ? { entryDate: dateFilter } : {}),
      },
    },
    select: { accountId: true, debit: true, credit: true },
  });

  const totals = new Map<
    string,
    { debit: Prisma.Decimal; credit: Prisma.Decimal }
  >();
  for (const a of accounts) totals.set(a.id, { debit: ZERO, credit: ZERO });
  for (const l of lines) {
    const cur = totals.get(l.accountId);
    if (!cur) continue;
    cur.debit = cur.debit.plus(l.debit);
    cur.credit = cur.credit.plus(l.credit);
  }
  return { accounts, totals };
}

export function defaultCurrentMonthIstRange(): { from: string; to: string } {
  const now = new Date();
  const today = formatIstDateKey(now);
  const from = `${today.slice(0, 7)}-01`;
  return { from, to: today };
}

export interface CashFlowStatement {
  from: string;
  to: string;
  openingLiquidCash: string;
  openingDrawerCash: string;
  openingBankCash: string;
  operating: {
    cashAndDigitalSales: string;
    udhaarCollected: string;
    purchasesPaid: string;
    suppliersPaid: string;
    operatingExpensesPaid: string;
    staffAdvancesNet: string;
    gstTaxPaid: string;
    otherOperating: string;
    netOperatingCashFlow: string;
  };
  financing: {
    ownerCapitalIn: string;
    ownerDrawingsOut: string;
    netFinancingCashFlow: string;
  };
  openingAdjustments: string;
  drawerNetTransfer: string;
  bankNetTransfer: string;
  netCashChange: string;
  expectedDrawerCash: string;
  closingLiquidCash: string;
  closingDrawerCash: string;
  closingBankCash: string;
  isReconciled: boolean;
  drawerReconciled: boolean;
  /** Internal map of IST dateKey -> operating cash flow delta for trend charts. */
  operatingByDay: Map<string, Prisma.Decimal>;
}

export async function getCashFlowStatement(
  db: PrismaClient,
  businessId: string,
  rawFrom?: string,
  rawTo?: string,
): Promise<{ data?: CashFlowStatement; error?: string }> {
  const defaults = defaultCurrentMonthIstRange();
  const from = rawFrom?.trim() || defaults.from;
  const to = rawTo?.trim() || defaults.to;
  const startUtc = parseIstDateBound(from, false);
  const isToDay = /^\d{4}-\d{2}-\d{2}$/.test(to);
  const endUtc = parseIstDateBound(to, isToDay);
  if (!startUtc || !endUtc) {
    return { error: "Invalid cash flow date range." };
  }
  if (endUtc.getTime() < startUtc.getTime() || (isToDay && endUtc.getTime() <= startUtc.getTime())) {
    return { error: "End date must be on or after start date." };
  }

  await ensureDefaultAccounts(db, businessId);
  const periodFilter: Prisma.DateTimeFilter = isToDay
    ? { gte: startUtc, lt: endUtc }
    : { gte: startUtc, lte: endUtc };
  const closingFilter: Prisma.DateTimeFilter = isToDay
    ? { lt: endUtc }
    : { lte: endUtc };

  const [openingLines, closingLines, periodEntries] = await Promise.all([
    db.journalLine.findMany({
      where: {
        journalEntry: { businessId, entryDate: { lt: startUtc } },
        account: { code: { in: ["1010", "1020"] } },
      },
      select: { debit: true, credit: true, account: { select: { code: true } } },
    }),
    db.journalLine.findMany({
      where: {
        journalEntry: { businessId, entryDate: closingFilter },
        account: { code: { in: ["1010", "1020"] } },
      },
      select: { debit: true, credit: true, account: { select: { code: true } } },
    }),
    db.journalEntry.findMany({
      where: {
        businessId,
        entryDate: periodFilter,
        lines: { some: { account: { code: { in: ["1010", "1020"] } } } },
      },
      include: {
        lines: {
          include: { account: { select: { code: true } } },
        },
      },
      orderBy: [{ entryDate: "asc" }, { createdAt: "asc" }],
    }),
  ]);

  let openingDrawerCash = ZERO;
  let openingBankCash = ZERO;
  for (const l of openingLines) {
    const net = l.debit.minus(l.credit);
    if (l.account.code === "1010") openingDrawerCash = openingDrawerCash.plus(net);
    else openingBankCash = openingBankCash.plus(net);
  }
  const openingLiquidCash = openingDrawerCash.plus(openingBankCash);

  let closingDrawerCash = ZERO;
  let closingBankCash = ZERO;
  for (const l of closingLines) {
    const net = l.debit.minus(l.credit);
    if (l.account.code === "1010") closingDrawerCash = closingDrawerCash.plus(net);
    else closingBankCash = closingBankCash.plus(net);
  }
  const closingLiquidCash = closingDrawerCash.plus(closingBankCash);

  // Batch-resolve original entries for REVERSAL / EXPENSE_VOID entries.
  const reversalIds = Array.from(
    new Set(
      periodEntries
        .filter((e) => e.reversalOfId)
        .map((e) => e.reversalOfId as string),
    ),
  );
  const originalMap = new Map<
    string,
    { sourceType: JournalSourceType; hasStaffAdvance: boolean }
  >();
  if (reversalIds.length > 0) {
    const originals = await db.journalEntry.findMany({
      where: { businessId, id: { in: reversalIds } },
      select: {
        id: true,
        sourceType: true,
        lines: { select: { account: { select: { code: true } } } },
      },
    });
    for (const o of originals) {
      originalMap.set(o.id, {
        sourceType: o.sourceType,
        hasStaffAdvance: o.lines.some((l) => l.account.code === "1400"),
      });
    }
  }

  let cashAndDigitalSales = ZERO;
  let udhaarCollected = ZERO;
  let purchasesPaid = ZERO;
  let suppliersPaid = ZERO;
  let operatingExpensesPaid = ZERO;
  let staffAdvancesNet = ZERO;
  let gstTaxPaid = ZERO;
  let otherOperating = ZERO;
  let ownerCapitalIn = ZERO;
  let ownerDrawingsOut = ZERO;
  let openingAdjustments = ZERO;

  let drawerOperating = ZERO;
  let drawerFinancing = ZERO;
  let drawerOpeningAdjustments = ZERO;
  let drawerNetTransfer = ZERO;
  let bankNetTransfer = ZERO;
  const operatingByDay = new Map<string, Prisma.Decimal>();

  for (const entry of periodEntries) {
    let drawerDelta = ZERO;
    let bankDelta = ZERO;
    let hasStaffAdvance = false;
    for (const l of entry.lines) {
      const net = l.debit.minus(l.credit);
      if (l.account.code === "1010") drawerDelta = drawerDelta.plus(net);
      else if (l.account.code === "1020") bankDelta = bankDelta.plus(net);
      else if (l.account.code === "1400") hasStaffAdvance = true;
    }
    const delta = drawerDelta.plus(bankDelta);

    let effectiveType: JournalSourceType = entry.sourceType;
    if (
      (entry.sourceType === "REVERSAL" || entry.sourceType === "EXPENSE_VOID") &&
      entry.reversalOfId
    ) {
      const orig = originalMap.get(entry.reversalOfId);
      if (orig) {
        effectiveType = orig.sourceType;
        if (orig.hasStaffAdvance) hasStaffAdvance = true;
      } else if (entry.sourceType === "EXPENSE_VOID") {
        effectiveType = "EXPENSE";
      }
    }

    if (effectiveType === "TRANSFER") {
      drawerNetTransfer = drawerNetTransfer.plus(drawerDelta);
      bankNetTransfer = bankNetTransfer.plus(bankDelta);
      continue;
    }
    if (effectiveType === "OPENING_BALANCE") {
      openingAdjustments = openingAdjustments.plus(delta);
      drawerOpeningAdjustments = drawerOpeningAdjustments.plus(drawerDelta);
      continue;
    }
    if (effectiveType === "OWNER_CAPITAL") {
      ownerCapitalIn = ownerCapitalIn.plus(delta);
      drawerFinancing = drawerFinancing.plus(drawerDelta);
      continue;
    }
    if (effectiveType === "OWNER_DRAWING") {
      ownerDrawingsOut = ownerDrawingsOut.plus(delta);
      drawerFinancing = drawerFinancing.plus(drawerDelta);
      continue;
    }

    // Operating activities
    switch (effectiveType) {
      case "SALE":
        cashAndDigitalSales = cashAndDigitalSales.plus(delta);
        break;
      case "CUSTOMER_PAYMENT":
        udhaarCollected = udhaarCollected.plus(delta);
        break;
      case "PURCHASE":
        purchasesPaid = purchasesPaid.plus(delta);
        break;
      case "SUPPLIER_PAYMENT":
        suppliersPaid = suppliersPaid.plus(delta);
        break;
      case "EXPENSE":
        if (hasStaffAdvance) {
          staffAdvancesNet = staffAdvancesNet.plus(delta);
        } else {
          operatingExpensesPaid = operatingExpensesPaid.plus(delta);
        }
        break;
      case "TAX_PAYMENT":
        gstTaxPaid = gstTaxPaid.plus(delta);
        break;
      default:
        otherOperating = otherOperating.plus(delta);
        break;
    }
    drawerOperating = drawerOperating.plus(drawerDelta);

    const dayKey = formatIstDateKey(entry.entryDate);
    operatingByDay.set(dayKey, (operatingByDay.get(dayKey) ?? ZERO).plus(delta));
  }

  const netOperatingCashFlow = cashAndDigitalSales
    .plus(udhaarCollected)
    .plus(purchasesPaid)
    .plus(suppliersPaid)
    .plus(operatingExpensesPaid)
    .plus(staffAdvancesNet)
    .plus(gstTaxPaid)
    .plus(otherOperating);

  const netFinancingCashFlow = ownerCapitalIn.plus(ownerDrawingsOut);
  const netCashChange = netOperatingCashFlow
    .plus(netFinancingCashFlow)
    .plus(openingAdjustments);
  const expectedDrawerCash = openingDrawerCash
    .plus(drawerOperating)
    .plus(drawerFinancing)
    .plus(drawerOpeningAdjustments)
    .plus(drawerNetTransfer);

  const isReconciled = openingLiquidCash
    .plus(netCashChange)
    .equals(closingLiquidCash);
  const drawerReconciled = expectedDrawerCash.equals(closingDrawerCash);

  return {
    data: {
      from,
      to,
      openingLiquidCash: openingLiquidCash.toFixed(2),
      openingDrawerCash: openingDrawerCash.toFixed(2),
      openingBankCash: openingBankCash.toFixed(2),
      operating: {
        cashAndDigitalSales: cashAndDigitalSales.toFixed(2),
        udhaarCollected: udhaarCollected.toFixed(2),
        purchasesPaid: purchasesPaid.toFixed(2),
        suppliersPaid: suppliersPaid.toFixed(2),
        operatingExpensesPaid: operatingExpensesPaid.toFixed(2),
        staffAdvancesNet: staffAdvancesNet.toFixed(2),
        gstTaxPaid: gstTaxPaid.toFixed(2),
        otherOperating: otherOperating.toFixed(2),
        netOperatingCashFlow: netOperatingCashFlow.toFixed(2),
      },
      financing: {
        ownerCapitalIn: ownerCapitalIn.toFixed(2),
        ownerDrawingsOut: ownerDrawingsOut.toFixed(2),
        netFinancingCashFlow: netFinancingCashFlow.toFixed(2),
      },
      openingAdjustments: openingAdjustments.toFixed(2),
      drawerNetTransfer: drawerNetTransfer.toFixed(2),
      bankNetTransfer: bankNetTransfer.toFixed(2),
      netCashChange: netCashChange.toFixed(2),
      expectedDrawerCash: expectedDrawerCash.toFixed(2),
      closingLiquidCash: closingLiquidCash.toFixed(2),
      closingDrawerCash: closingDrawerCash.toFixed(2),
      closingBankCash: closingBankCash.toFixed(2),
      isReconciled,
      drawerReconciled,
      operatingByDay,
    },
  };
}

export async function computeProfitAndLossData(
  db: PrismaClient,
  businessId: string,
  dateFilter?: Prisma.DateTimeFilter,
) {
  await ensureDefaultAccounts(db, businessId);
  const { accounts, totals } = await getAccountTotals(db, businessId, dateFilter);

  const revenueItems: Array<{ code: string; name: string; amount: string }> = [];
  const operatingExpenses: Array<{ code: string; name: string; amount: string }> =
    [];
  let revenue = ZERO;
  let netSales = ZERO;
  let otherIncome = ZERO;
  let cogs = ZERO;
  let totalOpEx = ZERO;
  let operatingExpensesOnly = ZERO;
  let stockLoss = ZERO;

  for (const a of accounts) {
    const t = totals.get(a.id)!;
    if (a.type === "INCOME") {
      const bal = t.credit.minus(t.debit);
      if (!bal.isZero()) {
        revenueItems.push({ code: a.code, name: a.name, amount: bal.toFixed(2) });
      }
      if (a.code === "4010") netSales = netSales.plus(bal);
      else otherIncome = otherIncome.plus(bal);
      revenue = revenue.plus(bal);
    } else if (a.type === "EXPENSE") {
      const bal = t.debit.minus(t.credit);
      if (a.code === "5010") {
        cogs = cogs.plus(bal);
      } else {
        if (!bal.isZero()) {
          operatingExpenses.push({
            code: a.code,
            name: a.name,
            amount: bal.toFixed(2),
          });
        }
        if (a.code === "5020") stockLoss = stockLoss.plus(bal);
        else operatingExpensesOnly = operatingExpensesOnly.plus(bal);
        totalOpEx = totalOpEx.plus(bal);
      }
    }
  }

  const grossProfit = revenue.minus(cogs);
  const grossMarginPct = revenue.gt(ZERO)
    ? grossProfit.mul(100).div(revenue).toDecimalPlaces(2, HALF_UP).toFixed(2)
    : "0.00";
  const netProfit = grossProfit.minus(totalOpEx);

  const billWhere: Prisma.BillWhereInput = { businessId, status: "COMPLETED" };
  if (dateFilter) billWhere.createdAt = dateFilter;
  const unpricedSaleItemsCount = await db.billItem.count({
    where: {
      bill: billWhere,
      OR: [{ unitCostSnapshot: null }, { unitCostSnapshot: { lte: ZERO } }],
    },
  });

  return {
    revenueItems,
    revenue: revenue.toFixed(2),
    netSales: netSales.toFixed(2),
    otherIncome: otherIncome.toFixed(2),
    cogs: cogs.toFixed(2),
    grossProfit: grossProfit.toFixed(2),
    grossMarginPct,
    operatingExpenses,
    operatingExpensesOnly: operatingExpensesOnly.toFixed(2),
    stockLoss: stockLoss.toFixed(2),
    totalOperatingExpenses: totalOpEx.toFixed(2),
    netProfit: netProfit.toFixed(2),
    unpricedSaleItemsCount,
  };
}

export async function computeBalanceSheetData(
  db: PrismaClient,
  businessId: string,
  dateFilter?: Prisma.DateTimeFilter,
) {
  await ensureDefaultAccounts(db, businessId);
  const [{ accounts, totals }, products, customers, suppliers, unpricedCount] =
    await Promise.all([
      getAccountTotals(db, businessId, dateFilter),
      db.storeProduct.findMany({
        where: { businessId },
        select: { currentQty: true, avgUnitCost: true, lastPurchasePrice: true },
      }),
      db.customer.aggregate({
        where: { businessId },
        _sum: { currentBalance: true },
      }),
      db.supplier.aggregate({
        where: { businessId },
        _sum: { currentPayable: true },
      }),
      db.billItem.count({
        where: {
          bill: {
            businessId,
            status: "COMPLETED",
            ...(dateFilter ? { createdAt: dateFilter } : {}),
          },
          OR: [{ unitCostSnapshot: null }, { unitCostSnapshot: { lte: ZERO } }],
        },
      }),
    ]);

  const assets: Array<{ code: string; name: string; amount: string }> = [];
  const liabilities: Array<{ code: string; name: string; amount: string }> = [];
  const equity: Array<{ code: string; name: string; amount: string }> = [];

  let totalAssets = ZERO;
  let totalLiabilities = ZERO;
  let totalEquity = ZERO;
  let totalIncome = ZERO;
  let totalExpenses = ZERO;
  let glInventory = ZERO;
  let glAr = ZERO;
  let glAp = ZERO;

  for (const a of accounts) {
    const t = totals.get(a.id)!;
    if (a.type === "ASSET") {
      const bal = t.debit.minus(t.credit);
      totalAssets = totalAssets.plus(bal);
      if (a.code === "1100") glAr = bal;
      if (a.code === "1200") glInventory = bal;
      assets.push({ code: a.code, name: a.name, amount: bal.toFixed(2) });
    } else if (a.type === "LIABILITY") {
      const bal = t.credit.minus(t.debit);
      totalLiabilities = totalLiabilities.plus(bal);
      if (a.code === "2010") glAp = bal;
      liabilities.push({ code: a.code, name: a.name, amount: bal.toFixed(2) });
    } else if (a.type === "EQUITY") {
      const bal = t.credit.minus(t.debit);
      totalEquity = totalEquity.plus(bal);
      equity.push({ code: a.code, name: a.name, amount: bal.toFixed(2) });
    } else if (a.type === "INCOME") {
      totalIncome = totalIncome.plus(t.credit.minus(t.debit));
    } else if (a.type === "EXPENSE") {
      totalExpenses = totalExpenses.plus(t.debit.minus(t.credit));
    }
  }

  const retainedEarnings = totalIncome.minus(totalExpenses);
  equity.push({
    code: "3900",
    name: "Current Retained Earnings",
    amount: retainedEarnings.toFixed(2),
  });
  totalEquity = totalEquity.plus(retainedEarnings);

  const totalLiabilitiesAndEquity = totalLiabilities.plus(totalEquity);
  const balanceDiff = totalAssets.minus(totalLiabilitiesAndEquity);

  let subledgerStock = ZERO;
  for (const p of products) {
    const unitCost = p.avgUnitCost ?? p.lastPurchasePrice ?? ZERO;
    if (p.currentQty.gt(ZERO) && unitCost.gt(ZERO)) {
      subledgerStock = subledgerStock.plus(
        p.currentQty.mul(unitCost).toDecimalPlaces(2, HALF_UP),
      );
    }
  }
  const subledgerAr = customers._sum.currentBalance ?? ZERO;
  const subledgerAp = suppliers._sum.currentPayable ?? ZERO;

  const warnings: string[] = [];
  if (!balanceDiff.isZero()) {
    warnings.push(`Balance Sheet differs by ₹${balanceDiff.toFixed(2)}.`);
  }
  if (unpricedCount > 0) {
    warnings.push(
      `${unpricedCount} sold item(s) have no cost price snapshot yet.`,
    );
  }
  if (!subledgerStock.equals(glInventory)) {
    warnings.push(
      `Inventory book value (₹${glInventory.toFixed(2)}) differs from live stock valuation (₹${subledgerStock.toFixed(2)}).`,
    );
  }
  if (!subledgerAr.equals(glAr)) {
    warnings.push(
      `Customer Udhaar GL (₹${glAr.toFixed(2)}) differs from Customer balances (₹${subledgerAr.toFixed(2)}).`,
    );
  }
  if (!subledgerAp.equals(glAp)) {
    warnings.push(
      `Supplier AP GL (₹${glAp.toFixed(2)}) differs from Supplier payables (₹${subledgerAp.toFixed(2)}).`,
    );
  }

  return {
    assets,
    totalAssets: totalAssets.toFixed(2),
    liabilities,
    totalLiabilities: totalLiabilities.toFixed(2),
    equity,
    totalEquity: totalEquity.toFixed(2),
    totalLiabilitiesAndEquity: totalLiabilitiesAndEquity.toFixed(2),
    balanceDiff: balanceDiff.toFixed(2),
    isBalanced: balanceDiff.isZero(),
    unpricedSaleItemsCount: unpricedCount,
    reconciliation: {
      stockValuationCheck: {
        bookBalance: glInventory.toFixed(2),
        subledgerBalance: subledgerStock.toFixed(2),
        variance: glInventory.minus(subledgerStock).toFixed(2),
      },
      arCheck: {
        bookBalance: glAr.toFixed(2),
        subledgerBalance: subledgerAr.toFixed(2),
        variance: glAr.minus(subledgerAr).toFixed(2),
      },
      apCheck: {
        bookBalance: glAp.toFixed(2),
        subledgerBalance: subledgerAp.toFixed(2),
        variance: glAp.minus(subledgerAp).toFixed(2),
      },
    },
    warnings,
  };
}

export function attachAccountingRoutes(
  router: Router,
  db: PrismaClient,
  owner: RequestHandler,
) {
  router.get("/:id/accounting/settings", owner, async (_req, res) => {
    const businessId = res.locals.member.businessId as string;
    const biz = await db.business.findUniqueOrThrow({
      where: { id: businessId },
      select: { isGstRegistered: true },
    });
    const gstLines = await db.journalLine.count({
      where: {
        journalEntry: { businessId },
        account: { code: { in: ["1300", "2100"] } },
      },
    });
    send(res, {
      isGstRegistered: biz.isGstRegistered,
      hasPostedGstEntries: gstLines > 0,
    });
  });

  router.patch("/:id/accounting/settings", owner, async (req, res) => {
    const input = settingsPatchSchema.parse(req.body);
    const businessId = res.locals.member.businessId as string;
    const actorId = res.locals.userId as string;

    const current = await db.business.findUniqueOrThrow({
      where: { id: businessId },
      select: { isGstRegistered: true },
    });
    if (current.isGstRegistered !== input.isGstRegistered) {
      const gstLines = await db.journalLine.count({
        where: {
          journalEntry: { businessId },
          account: { code: { in: ["1300", "2100"] } },
        },
      });
      if (gstLines > 0 && !input.confirmOverride) {
        return fail(
          res,
          409,
          "GST_ENTRIES_EXIST",
          "Posted GST entries already exist. Confirm override to change GST registration status.",
        );
      }
    }

    const updated = await db.$transaction(async (tx) => {
      const biz = await tx.business.update({
        where: { id: businessId },
        data: { isGstRegistered: input.isGstRegistered },
        select: { isGstRegistered: true },
      });
      await tx.auditLog.create({
        data: {
          businessId,
          actorId,
          action: "accounting.settings_updated",
        },
      });
      return biz;
    });
    send(res, updated);
  });

  router.post("/:id/accounting/entries", owner, async (req, res) => {
    const input = manualEntrySchema.parse(req.body);
    const businessId = res.locals.member.businessId as string;
    const actorId = res.locals.userId as string;
    const entryDate = input.entryDate ?? new Date();

    const codeFor = (a: "CASH" | "BANK") => (a === "CASH" ? "1010" : "1020");

    let sourceType: JournalSourceType = input.type;
    let description = input.description ?? "";
    let lines: JournalLineInput[] = [];

    if (input.type === "OWNER_CAPITAL") {
      description = description || "Owner added capital";
      lines = [
        { accountCode: codeFor(input.account), debit: input.amount },
        { accountCode: "3010", credit: input.amount },
      ];
    } else if (input.type === "OWNER_DRAWING") {
      description = description || "Owner drawing";
      lines = [
        { accountCode: "3020", debit: input.amount },
        { accountCode: codeFor(input.account), credit: input.amount },
      ];
    } else if (input.type === "TRANSFER") {
      if (input.fromAccount === input.toAccount) {
        return fail(
          res,
          400,
          "INVALID_INPUT",
          "Source and destination accounts must be different.",
        );
      }
      description =
        description || `Transfer ${input.fromAccount} → ${input.toAccount}`;
      lines = [
        { accountCode: codeFor(input.toAccount), debit: input.amount },
        { accountCode: codeFor(input.fromAccount), credit: input.amount },
      ];
    } else if (input.type === "TAX_PAYMENT") {
      const total = input.cashPaid.plus(input.inputGstOffset);
      if (!total.gt(ZERO)) {
        return fail(
          res,
          400,
          "INVALID_INPUT",
          "Enter cash paid or input GST offset greater than zero.",
        );
      }
      description = description || "GST remittance / offset";
      lines = [
        { accountCode: "2100", debit: total },
        { accountCode: codeFor(input.account), credit: input.cashPaid },
        { accountCode: "1300", credit: input.inputGstOffset },
      ];
    } else {
      // OPENING_BALANCE
      const totalAssets = input.cash
        .plus(input.bank)
        .plus(input.ar)
        .plus(input.stock);
      const equity = totalAssets.minus(input.ap);
      if (totalAssets.isZero() && input.ap.isZero()) {
        return fail(
          res,
          400,
          "INVALID_INPUT",
          "Enter at least one non-zero opening balance.",
        );
      }
      sourceType = "OPENING_BALANCE";
      description = description || "Opening balance";
      lines = [
        { accountCode: "1010", debit: input.cash },
        { accountCode: "1020", debit: input.bank },
        { accountCode: "1100", debit: input.ar },
        { accountCode: "1200", debit: input.stock },
        { accountCode: "2010", credit: input.ap },
      ];
      if (equity.gt(ZERO)) lines.push({ accountCode: "3010", credit: equity });
      else if (equity.lt(ZERO))
        lines.push({ accountCode: "3010", debit: equity.neg() });
    }

    const entry = await db.$transaction(async (tx) => {
      const posted = await postJournalEntry(tx, {
        businessId,
        entryDate,
        sourceType,
        description,
        createdByUserId: actorId,
        lines,
      });
      await tx.auditLog.create({
        data: {
          businessId,
          actorId,
          targetId: posted.id,
          action: "accounting.entry_posted",
        },
      });
      return posted;
    });

    send(
      res,
      {
        id: entry.id,
        entryDate: entry.entryDate,
        sourceType: entry.sourceType,
        description: entry.description,
        createdBy: entry.createdBy,
        lines: entry.lines.map((l) => ({
          id: l.id,
          accountCode: l.account.code,
          accountName: l.account.name,
          accountType: l.account.type,
          debit: l.debit.toFixed(2),
          credit: l.credit.toFixed(2),
          memo: l.memo,
        })),
      },
      201,
    );
  });

  router.get("/:id/accounting/profit-and-loss", owner, async (req, res) => {
    const query = dateRangeQuery.parse(req.query);
    const businessId = res.locals.member.businessId as string;
    const range = buildIstRangeFilter(query.from, query.to);
    if (range.error) return fail(res, 400, "INVALID_INPUT", range.error);

    const data = await computeProfitAndLossData(db, businessId, range.filter);
    send(res, {
      revenueItems: data.revenueItems,
      revenue: data.revenue,
      cogs: data.cogs,
      grossProfit: data.grossProfit,
      grossMarginPct: data.grossMarginPct,
      operatingExpenses: data.operatingExpenses,
      totalOperatingExpenses: data.totalOperatingExpenses,
      netProfit: data.netProfit,
      unpricedSaleItemsCount: data.unpricedSaleItemsCount,
    });
  });

  router.get("/:id/accounting/cash-flow", owner, async (req, res) => {
    const query = dateRangeQuery.parse(req.query);
    const businessId = res.locals.member.businessId as string;
    const result = await getCashFlowStatement(
      db,
      businessId,
      query.from,
      query.to,
    );
    if (result.error || !result.data) {
      return fail(res, 400, "INVALID_INPUT", result.error ?? "Invalid range.");
    }
    const { operatingByDay: _unused, ...publicCashFlow } = result.data;
    void _unused;
    send(res, publicCashFlow);
  });

  router.get("/:id/accounting/balance-sheet", owner, async (req, res) => {
    const { asOf } = asOfQuery.parse(req.query);
    const businessId = res.locals.member.businessId as string;
    let dateFilter: Prisma.DateTimeFilter | undefined;
    if (asOf) {
      const isDay = /^\d{4}-\d{2}-\d{2}$/.test(asOf);
      const end = parseIstDateBound(asOf, isDay);
      if (!end) return fail(res, 400, "INVALID_INPUT", "Invalid asOf date.");
      dateFilter = isDay ? { lt: end } : { lte: end };
    }

    const data = await computeBalanceSheetData(db, businessId, dateFilter);
    send(res, data);
  });

  router.get("/:id/accounting/trial-balance", owner, async (req, res) => {
    const { asOf } = asOfQuery.parse(req.query);
    const businessId = res.locals.member.businessId as string;
    let dateFilter: Prisma.DateTimeFilter | undefined;
    if (asOf) {
      const isDay = /^\d{4}-\d{2}-\d{2}$/.test(asOf);
      const end = parseIstDateBound(asOf, isDay);
      if (!end) return fail(res, 400, "INVALID_INPUT", "Invalid asOf date.");
      dateFilter = isDay ? { lt: end } : { lte: end };
    }

    await ensureDefaultAccounts(db, businessId);
    const { accounts, totals } = await getAccountTotals(
      db,
      businessId,
      dateFilter,
    );

    let totalDebits = ZERO;
    let totalCredits = ZERO;
    const rows = accounts.map((a) => {
      const t = totals.get(a.id)!;
      totalDebits = totalDebits.plus(t.debit);
      totalCredits = totalCredits.plus(t.credit);
      return {
        code: a.code,
        name: a.name,
        type: a.type,
        debit: t.debit.toFixed(2),
        credit: t.credit.toFixed(2),
      };
    });

    send(res, {
      rows,
      totalDebits: totalDebits.toFixed(2),
      totalCredits: totalCredits.toFixed(2),
      isBalanced: totalDebits.equals(totalCredits),
    });
  });

  router.get("/:id/accounting/journal", owner, async (req, res) => {
    const query = journalQuery.parse(req.query);
    const businessId = res.locals.member.businessId as string;
    const range = buildIstRangeFilter(query.from, query.to);
    if (range.error) return fail(res, 400, "INVALID_INPUT", range.error);

    const where: Prisma.JournalEntryWhereInput = { businessId };
    if (range.filter) where.entryDate = range.filter;
    if (query.sourceType) where.sourceType = query.sourceType;

    const skip = (query.page - 1) * query.limit;
    const [total, entries] = await Promise.all([
      db.journalEntry.count({ where }),
      db.journalEntry.findMany({
        where,
        include: {
          createdBy: { select: { id: true, name: true } },
          lines: {
            include: {
              account: { select: { code: true, name: true, type: true } },
            },
            orderBy: { debit: "desc" },
          },
        },
        orderBy: [{ entryDate: "desc" }, { createdAt: "desc" }],
        skip,
        take: query.limit,
      }),
    ]);

    send(res, {
      entries: entries.map((e) => ({
        id: e.id,
        entryDate: e.entryDate,
        sourceType: e.sourceType,
        sourceId: e.sourceId,
        description: e.description,
        reversalOfId: e.reversalOfId,
        createdBy: e.createdBy,
        createdAt: e.createdAt,
        lines: e.lines.map((l) => ({
          id: l.id,
          accountCode: l.account.code,
          accountName: l.account.name,
          accountType: l.account.type,
          debit: l.debit.toFixed(2),
          credit: l.credit.toFixed(2),
          memo: l.memo,
        })),
      })),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    });
  });
}
