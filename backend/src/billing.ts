import { Router, type RequestHandler } from "express";
import { Prisma, type PrismaClient, type Role } from "@prisma/client";
import { z } from "zod";
import { fail, send } from "./http.js";
import { buildIstRangeFilter, istDayStart } from "./invoices.js";
import {
  mapPaymentMethodToAccountCode,
  postJournalEntry,
  type JournalLineInput,
} from "./accounting.js";

const HALF_UP = Prisma.Decimal.ROUND_HALF_UP;
const HUNDRED = new Prisma.Decimal(100);
const ZERO = new Prisma.Decimal(0);

function toDecimalString(v: string | number): string | null {
  const s =
    typeof v === "number" ? (Number.isFinite(v) ? String(v) : "") : v.trim();
  return /^-?\d+(\.\d+)?$/.test(s) ? s : null;
}

const decimalSchema = (
  maxDecimals: number,
  opts: { strictPositive?: boolean; min?: number; max?: number } = {},
) =>
  z.union([z.string(), z.number()]).transform((v, ctx) => {
    const s = toDecimalString(v);
    if (s === null) {
      ctx.addIssue({ code: "custom", message: "Invalid decimal" });
      return z.NEVER;
    }
    const frac = s.split(".")[1];
    if (frac && frac.length > maxDecimals) {
      ctx.addIssue({ code: "custom", message: "Too many decimal places" });
      return z.NEVER;
    }
    const d = new Prisma.Decimal(s);
    if (d.isNegative()) {
      ctx.addIssue({ code: "custom", message: "Must be non-negative" });
      return z.NEVER;
    }
    if (opts.strictPositive && !d.greaterThan(0)) {
      ctx.addIssue({ code: "custom", message: "Must be greater than zero" });
      return z.NEVER;
    }
    if (opts.min !== undefined && d.lessThan(opts.min)) {
      ctx.addIssue({ code: "custom", message: "Below minimum" });
      return z.NEVER;
    }
    if (opts.max !== undefined && d.greaterThan(opts.max)) {
      ctx.addIssue({ code: "custom", message: "Above maximum" });
      return z.NEVER;
    }
    return d;
  });

const qtyPositive = decimalSchema(3, { strictPositive: true, max: 999999999 });
const moneyNonNegative = decimalSchema(2, { min: 0, max: 9999999999 });
const moneyPositive = decimalSchema(2, {
  strictPositive: true,
  max: 9999999999,
});

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => (s === "" ? null : s))
    .nullable()
    .optional();

const paymentMethodSchema = z.enum([
  "CASH",
  "UPI",
  "DEBIT_CARD",
  "CREDIT_CARD",
  "UDHAAR",
]);

const customerCreateSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  phone: z
    .string()
    .trim()
    .transform((s) => (s === "" ? null : s))
    .refine(
      (s) => s === null || /^\+?[0-9]{7,15}$/.test(s),
      "Invalid phone number",
    )
    .nullable()
    .optional(),
});

const customerSearchQuery = z.strictObject({
  q: z.string().trim().max(100).optional(),
  hasBalance: z.enum(["true", "false"]).optional(),
  sort: z.enum(["balance_desc", "name"]).default("name"),
});

const customerPatchSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(120).optional(),
    phone: z
      .string()
      .trim()
      .transform((s) => (s === "" ? null : s))
      .refine(
        (s) => s === null || /^\+?[0-9]{7,15}$/.test(s),
        "Invalid phone number",
      )
      .nullable()
      .optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0);

const customerPaymentSchema = z.strictObject({
  clientRequestId: z.string().trim().min(8).max(120),
  amount: moneyPositive,
  paymentMethod: z.enum(["CASH", "UPI", "DEBIT_CARD", "CREDIT_CARD"]),
  note: optionalText(500),
  billId: z.uuid().optional(),
});

const billCollectSchema = z.strictObject({
  clientRequestId: z.string().trim().min(8).max(120),
  amount: moneyPositive,
  paymentMethod: z.enum(["CASH", "UPI", "DEBIT_CARD", "CREDIT_CARD"]),
  note: optionalText(500),
});

const billListQuery = z.strictObject({
  from: z.string().trim().max(40).optional(),
  to: z.string().trim().max(40).optional(),
  staffId: z.uuid().optional(),
  paymentStatus: z.enum(["PAID", "PARTIAL", "DUE"]).optional(),
  method: paymentMethodSchema.optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const createBillSchema = z.strictObject({
  clientRequestId: z.string().trim().min(8).max(120),
  items: z
    .array(
      z.strictObject({
        storeProductId: z.uuid(),
        qty: qtyPositive,
      }),
    )
    .min(1)
    .max(200),
  discountAmount: moneyNonNegative.default(ZERO),
  customerId: z.uuid().nullable().optional(),
  payments: z
    .array(
      z.strictObject({
        method: paymentMethodSchema,
        amount: moneyPositive,
        reference: optionalText(100),
      }),
    )
    .max(20)
    .default([]),
  cashTendered: moneyNonNegative.nullable().optional(),
  note: optionalText(500),
});

class BillingError extends Error {
  constructor(
    public status: number,
    public code: string,
    message?: string,
  ) {
    super(message ?? code);
  }
}

function formatTrimmed(d: Prisma.Decimal): string {
  const s = d.toString();
  if (!s.includes(".")) return s;
  return s.replace(/\.?0+$/, "");
}

function allocateDiscounts(
  rawTotals: Prisma.Decimal[],
  discountTotal: Prisma.Decimal,
  subtotal: Prisma.Decimal,
): Prisma.Decimal[] {
  const n = rawTotals.length;
  const allocated = rawTotals.map(() => ZERO);
  if (discountTotal.isZero() || subtotal.isZero() || n === 0) return allocated;

  let remaining = discountTotal;
  for (let i = 0; i < n - 1; i++) {
    const share = discountTotal
      .mul(rawTotals[i])
      .div(subtotal)
      .toDecimalPlaces(2, HALF_UP);
    const capped = Prisma.Decimal.min(share, rawTotals[i], remaining);
    allocated[i] = capped;
    remaining = remaining.minus(capped);
  }

  // Place rounding remainder on last line, ensuring it stays within [0, rawTotals[last]].
  const lastIdx = n - 1;
  const lastCap = Prisma.Decimal.min(remaining, rawTotals[lastIdx]);
  allocated[lastIdx] = lastCap;
  remaining = remaining.minus(lastCap);

  // If rounding caused overflow above the last line, distribute leftover backward.
  for (let i = lastIdx - 1; i >= 0 && remaining.gt(0); i--) {
    const room = rawTotals[i].minus(allocated[i]);
    if (room.gt(0)) {
      const add = Prisma.Decimal.min(room, remaining);
      allocated[i] = allocated[i].plus(add);
      remaining = remaining.minus(add);
    }
  }
  return allocated;
}

const billInclude = {
  business: { select: { name: true, address: true, phone: true, gstin: true } },
  customer: {
    select: { id: true, name: true, phone: true, currentBalance: true },
  },
  createdBy: { select: { id: true, name: true, loginId: true } },
  items: { orderBy: { id: "asc" as const } },
  payments: { orderBy: { createdAt: "asc" as const } },
  settlements: {
    include: {
      ledgerEntry: {
        select: {
          id: true,
          paymentMethod: true,
          note: true,
          createdAt: true,
          createdBy: { select: { id: true, name: true } },
        },
      },
    },
    orderBy: { createdAt: "asc" as const },
  },
};

type FullBill = Prisma.BillGetPayload<{ include: typeof billInclude }>;

function computeEstimatedMargin(
  items: Array<{
    lineBaseAmount: Prisma.Decimal;
    unitCostSnapshot: Prisma.Decimal | null;
    qty: Prisma.Decimal;
  }>,
): { estimatedMargin: string; marginPartial: boolean } {
  let margin = ZERO;
  let partial = false;
  for (const item of items) {
    if (item.unitCostSnapshot === null) {
      partial = true;
      continue;
    }
    const cost = item.unitCostSnapshot
      .mul(item.qty)
      .toDecimalPlaces(2, HALF_UP);
    margin = margin.plus(item.lineBaseAmount.minus(cost));
  }
  return { estimatedMargin: margin.toFixed(2), marginPartial: partial };
}

function formatBillDetail(
  bill: FullBill,
  role: Role,
  idempotent = false,
  billedByRole: Role = "EMPLOYEE",
) {
  const base = {
    idempotent,
    id: bill.id,
    businessId: bill.businessId,
    business: bill.business,
    billNumber: bill.billNumber,
    clientRequestId: bill.clientRequestId,
    status: bill.status,
    subtotal: bill.subtotal.toFixed(2),
    discountType: bill.discountType,
    discountAmount: bill.discountAmount.toFixed(2),
    taxableValue: bill.taxableValue.toFixed(2),
    totalGst: bill.totalGst.toFixed(2),
    grandTotal: bill.grandTotal.toFixed(2),
    amountPaid: bill.amountPaid.toFixed(2),
    amountDue: bill.amountDue.toFixed(2),
    paymentStatus: bill.paymentStatus,
    cashTendered: bill.cashTendered?.toFixed(2) ?? null,
    changeReturned: bill.changeReturned?.toFixed(2) ?? null,
    note: bill.note,
    createdAt: bill.createdAt,
    createdBy: bill.createdBy,
    billedBy: {
      id: bill.createdBy.id,
      name: bill.createdBy.name,
      role: billedByRole,
    },
    customer: bill.customer
      ? {
          id: bill.customer.id,
          name: bill.customer.name,
          phone: bill.customer.phone,
          currentBalance: bill.customer.currentBalance.toFixed(2),
        }
      : null,
    items: bill.items.map((item) => {
      const itemBase = {
        id: item.id,
        storeProductId: item.storeProductId,
        productNameSnapshot: item.productNameSnapshot,
        brandSnapshot: item.brandSnapshot,
        packLabelSnapshot: item.packLabelSnapshot,
        baseUnitSnapshot: item.baseUnitSnapshot,
        hsnCodeSnapshot: item.hsnCodeSnapshot,
        gstRatePctSnapshot: formatTrimmed(item.gstRatePctSnapshot),
        priceIsTaxInclusiveSnapshot: item.priceIsTaxInclusiveSnapshot,
        unitPriceSnapshot: item.unitPriceSnapshot.toFixed(2),
        qty: formatTrimmed(item.qty),
        lineDiscountAmount: item.lineDiscountAmount.toFixed(2),
        lineBaseAmount: item.lineBaseAmount.toFixed(2),
        lineGstAmount: item.lineGstAmount.toFixed(2),
        lineTotal: item.lineTotal.toFixed(2),
      };
      if (role === "EMPLOYEE") return itemBase;
      return {
        ...itemBase,
        unitCostSnapshot: item.unitCostSnapshot?.toFixed(2) ?? null,
      };
    }),
    payments: bill.payments.map((p) => ({
      id: p.id,
      method: p.method,
      amount: p.amount.toFixed(2),
      reference: p.reference,
      createdAt: p.createdAt,
    })),
    settlements: bill.settlements.map((s) => ({
      id: s.id,
      amount: s.amount.toFixed(2),
      createdAt: s.createdAt,
      ledgerEntryId: s.ledgerEntry.id,
      paymentMethod: s.ledgerEntry.paymentMethod,
      note: s.ledgerEntry.note,
      collectedAt: s.ledgerEntry.createdAt,
      collectedBy: s.ledgerEntry.createdBy,
    })),
  };
  if (role === "EMPLOYEE") return base;
  return {
    ...base,
    ...computeEstimatedMargin(bill.items),
  };
}

type SettledBillResult = {
  billId: string;
  billNumber: string;
  allocatedAmount: string;
  newPaymentStatus: "PAID" | "PARTIAL" | "DUE";
  newAmountDue: string;
};

async function recordCustomerPaymentAndSettleBills(
  tx: Prisma.TransactionClient,
  params: {
    businessId: string;
    customerId: string;
    actorId: string;
    clientRequestId: string;
    amount: Prisma.Decimal;
    paymentMethod: "CASH" | "UPI" | "DEBIT_CARD" | "CREDIT_CARD";
    note: string | null;
    targetBillId?: string;
  },
) {
  const {
    businessId,
    customerId,
    actorId,
    clientRequestId,
    amount,
    paymentMethod,
    note,
    targetBillId,
  } = params;

  // Idempotency check
  const existing = await tx.customerLedgerEntry.findUnique({
    where: {
      businessId_clientRequestId: { businessId, clientRequestId },
    },
    include: {
      createdBy: { select: { id: true, name: true, loginId: true } },
      customer: {
        select: {
          id: true,
          name: true,
          phone: true,
          currentBalance: true,
          isActive: true,
        },
      },
      settlements: {
        include: {
          bill: {
            select: {
              id: true,
              billNumber: true,
              paymentStatus: true,
              amountDue: true,
            },
          },
        },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (existing) {
    return {
      idempotent: true,
      customer: existing.customer,
      entry: existing,
      settledBills: existing.settlements.map((s) => ({
        billId: s.bill.id,
        billNumber: s.bill.billNumber,
        allocatedAmount: s.amount.toFixed(2),
        newPaymentStatus: s.bill.paymentStatus,
        newAmountDue: s.bill.amountDue.toFixed(2),
      })),
    };
  }

  const customer = await tx.customer.findFirst({
    where: { id: customerId, businessId, isActive: true },
    select: { id: true, currentBalance: true },
  });
  if (!customer) {
    throw new BillingError(404, "NOT_FOUND", "Customer not found.");
  }

  const dec = await tx.customer.updateMany({
    where: {
      id: customerId,
      businessId,
      isActive: true,
      currentBalance: { gte: amount },
    },
    data: { currentBalance: { decrement: amount } },
  });
  if (dec.count === 0) {
    const latest = await tx.customer.findFirst({
      where: { id: customerId, businessId },
      select: { currentBalance: true },
    });
    throw new BillingError(
      409,
      "OVERPAYMENT",
      `Payment exceeds pending balance of ₹${(latest?.currentBalance ?? ZERO).toFixed(2)}.`,
    );
  }

  const updatedCustomer = await tx.customer.findUniqueOrThrow({
    where: { id: customerId },
    select: {
      id: true,
      name: true,
      phone: true,
      currentBalance: true,
      isActive: true,
    },
  });

  const entry = await tx.customerLedgerEntry.create({
    data: {
      businessId,
      customerId,
      billId: targetBillId ?? null,
      clientRequestId,
      entryType: "PAYMENT_RECEIVED",
      amount,
      paymentMethod,
      note,
      createdByUserId: actorId,
    },
    include: {
      createdBy: { select: { id: true, name: true, loginId: true } },
    },
  });

  // Load open COMPLETED bills for this customer oldest-first (FIFO).
  const openBills = await tx.bill.findMany({
    where: {
      businessId,
      customerId,
      status: "COMPLETED",
      amountDue: { gt: ZERO },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      billNumber: true,
      amountPaid: true,
      amountDue: true,
    },
  });

  const orderedBills = targetBillId
    ? [
        ...openBills.filter((b) => b.id === targetBillId),
        ...openBills.filter((b) => b.id !== targetBillId),
      ]
    : openBills;

  let remaining = amount;
  const settledBills: SettledBillResult[] = [];
  for (const bill of orderedBills) {
    if (!remaining.gt(ZERO)) break;
    const alloc = Prisma.Decimal.min(remaining, bill.amountDue);
    const newPaid = bill.amountPaid.plus(alloc);
    const newDue = bill.amountDue.minus(alloc);
    const newStatus: "PAID" | "PARTIAL" | "DUE" = newDue.isZero()
      ? "PAID"
      : newPaid.gt(ZERO)
        ? "PARTIAL"
        : "DUE";

    await tx.billSettlement.create({
      data: {
        businessId,
        billId: bill.id,
        ledgerEntryId: entry.id,
        amount: alloc,
      },
    });
    await tx.bill.update({
      where: { id: bill.id },
      data: {
        amountPaid: newPaid,
        amountDue: newDue,
        paymentStatus: newStatus,
      },
    });
    settledBills.push({
      billId: bill.id,
      billNumber: bill.billNumber,
      allocatedAmount: alloc.toFixed(2),
      newPaymentStatus: newStatus,
      newAmountDue: newDue.toFixed(2),
    });
    remaining = remaining.minus(alloc);
  }

  await tx.auditLog.create({
    data: {
      businessId,
      actorId,
      targetId: customerId,
      action: "customer.payment_received",
    },
  });

  await postJournalEntry(tx, {
    businessId,
    entryDate: new Date(),
    sourceType: "CUSTOMER_PAYMENT",
    sourceId: entry.id,
    description: `Udhaar payment from ${updatedCustomer.name}`,
    createdByUserId: actorId,
    lines: [
      { accountCode: mapPaymentMethodToAccountCode(paymentMethod), debit: amount },
      { accountCode: "1100", credit: amount },
    ],
  });

  return { idempotent: false, customer: updatedCustomer, entry, settledBills };
}

export function attachBillingRoutes(
  router: Router,
  db: PrismaClient,
  manager: RequestHandler,
) {
  // --- Customers & Udhaar ---
  router.get("/:id/customers", async (req, res) => {
    const { q, hasBalance, sort } = customerSearchQuery.parse(req.query);
    const businessId = res.locals.member.businessId as string;
    const where: Prisma.CustomerWhereInput = { businessId, isActive: true };
    if (hasBalance === "true") {
      where.currentBalance = { gt: ZERO };
    }
    if (q) {
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { phone: { contains: q, mode: "insensitive" } },
      ];
    }
    const orderBy: Prisma.CustomerOrderByWithRelationInput[] =
      sort === "balance_desc"
        ? [{ currentBalance: "desc" }, { name: "asc" }, { id: "asc" }]
        : [{ name: "asc" }, { id: "asc" }];

    const [customers, allDebtors] = await Promise.all([
      db.customer.findMany({
        where,
        select: { id: true, name: true, phone: true, currentBalance: true },
        orderBy,
        take: 100,
      }),
      db.customer.findMany({
        where: { businessId, isActive: true, currentBalance: { gt: ZERO } },
        select: { currentBalance: true },
      }),
    ]);

    const totalPending = allDebtors.reduce(
      (acc, c) => acc.plus(c.currentBalance),
      ZERO,
    );

    send(res, {
      customers: customers.map((c) => ({
        id: c.id,
        name: c.name,
        phone: c.phone,
        currentBalance: c.currentBalance.toFixed(2),
      })),
      summary: {
        totalPending: totalPending.toFixed(2),
        debtorsCount: allDebtors.length,
      },
    });
  });

  router.get("/:id/customers/:customerId", async (req, res) => {
    const customerId = z.uuid().parse(req.params.customerId);
    const businessId = res.locals.member.businessId as string;
    const customer = await db.customer.findFirst({
      where: { id: customerId, businessId },
      select: {
        id: true,
        name: true,
        phone: true,
        currentBalance: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    if (!customer) return fail(res, 404, "NOT_FOUND");
    const ledger = await db.customerLedgerEntry.findMany({
      where: { businessId, customerId },
      include: {
        bill: { select: { billNumber: true } },
        createdBy: { select: { id: true, name: true, loginId: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    send(res, {
      customer: {
        ...customer,
        currentBalance: customer.currentBalance.toFixed(2),
      },
      ledger: ledger.map((e) => ({
        id: e.id,
        entryType: e.entryType,
        amount: e.amount.toFixed(2),
        paymentMethod: e.paymentMethod,
        note: e.note,
        billId: e.billId,
        billNumber: e.bill?.billNumber ?? null,
        createdBy: e.createdBy,
        createdAt: e.createdAt,
      })),
    });
  });

  router.post("/:id/customers/:customerId/payments", async (req, res) => {
    const customerId = z.uuid().parse(req.params.customerId);
    const input = customerPaymentSchema.parse(req.body);
    const businessId = res.locals.member.businessId as string;
    const actorId = res.locals.userId as string;

    const formatEntry = (e: {
      id: string;
      entryType: string;
      amount: Prisma.Decimal;
      paymentMethod: string | null;
      note: string | null;
      billId: string | null;
      createdBy: { id: string; name: string; loginId: string | null };
      createdAt: Date;
    }) => ({
      id: e.id,
      entryType: e.entryType,
      amount: e.amount.toFixed(2),
      paymentMethod: e.paymentMethod,
      note: e.note,
      billId: e.billId,
      billNumber: null,
      createdBy: e.createdBy,
      createdAt: e.createdAt,
    });

    try {
      const outcome = await db.$transaction(async (tx) => {
        if (input.billId) {
          const targetBill = await tx.bill.findFirst({
            where: {
              id: input.billId,
              businessId,
              customerId,
              status: "COMPLETED",
            },
            select: { id: true },
          });
          if (!targetBill) {
            throw new BillingError(
              404,
              "NOT_FOUND",
              "Target bill was not found for this customer.",
            );
          }
        }
        return recordCustomerPaymentAndSettleBills(tx, {
          businessId,
          customerId,
          actorId,
          clientRequestId: input.clientRequestId,
          amount: input.amount,
          paymentMethod: input.paymentMethod,
          note: input.note ?? null,
          targetBillId: input.billId,
        });
      });

      send(
        res,
        {
          idempotent: outcome.idempotent,
          customer: {
            ...outcome.customer,
            currentBalance: outcome.customer.currentBalance.toFixed(2),
          },
          entry: formatEntry(outcome.entry),
          settledBills: outcome.settledBills,
        },
        outcome.idempotent ? 200 : 201,
      );
    } catch (err) {
      if (err instanceof BillingError) {
        return fail(res, err.status, err.code, err.message);
      }
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        const existing = await db.$transaction((tx) =>
          recordCustomerPaymentAndSettleBills(tx, {
            businessId,
            customerId,
            actorId,
            clientRequestId: input.clientRequestId,
            amount: input.amount,
            paymentMethod: input.paymentMethod,
            note: input.note ?? null,
            targetBillId: input.billId,
          }),
        );
        return send(
          res,
          {
            idempotent: true,
            customer: {
              ...existing.customer,
              currentBalance: existing.customer.currentBalance.toFixed(2),
            },
            entry: formatEntry(existing.entry),
            settledBills: existing.settledBills,
          },
          200,
        );
      }
      throw err;
    }
  });

  router.patch("/:id/customers/:customerId", manager, async (req, res) => {
    const customerId = z.uuid().parse(req.params.customerId);
    const input = customerPatchSchema.parse(req.body);
    const businessId = res.locals.member.businessId as string;
    const actorId = res.locals.userId as string;

    try {
      const updated = await db.$transaction(async (tx) => {
        const existing = await tx.customer.findFirst({
          where: { id: customerId, businessId },
        });
        if (!existing) {
          throw new BillingError(404, "NOT_FOUND", "Customer not found.");
        }
        if (input.isActive === false && existing.currentBalance.gt(ZERO)) {
          throw new BillingError(
            409,
            "CUSTOMER_HAS_BALANCE",
            `Clear pending balance of ₹${existing.currentBalance.toFixed(2)} before deactivating this customer.`,
          );
        }
        const customer = await tx.customer.update({
          where: { id: customerId },
          data: input,
          select: {
            id: true,
            name: true,
            phone: true,
            currentBalance: true,
            isActive: true,
          },
        });
        await tx.auditLog.create({
          data: {
            businessId,
            actorId,
            targetId: customerId,
            action: "customer.updated",
          },
        });
        return customer;
      });
      send(res, {
        ...updated,
        currentBalance: updated.currentBalance.toFixed(2),
      });
    } catch (err) {
      if (err instanceof BillingError) {
        return fail(res, err.status, err.code, err.message);
      }
      throw err;
    }
  });

  router.post("/:id/customers", async (req, res) => {
    const input = customerCreateSchema.parse(req.body);
    const businessId = res.locals.member.businessId as string;
    const customer = await db.customer.create({
      data: {
        businessId,
        name: input.name,
        phone: input.phone ?? null,
      },
      select: { id: true, name: true, phone: true, currentBalance: true },
    });
    send(
      res,
      {
        id: customer.id,
        name: customer.name,
        phone: customer.phone,
        currentBalance: customer.currentBalance.toFixed(2),
      },
      201,
    );
  });

  // --- Bills ---
  router.post("/:id/bills", async (req, res) => {
    const input = createBillSchema.parse(req.body);
    const businessId = res.locals.member.businessId as string;
    const actorId = res.locals.userId as string;
    const role = res.locals.member.role as Role;

    // Reject duplicate storeProductId lines cleanly.
    const seen = new Set<string>();
    for (const item of input.items) {
      if (seen.has(item.storeProductId)) {
        return fail(
          res,
          400,
          "INVALID_INPUT",
          "Duplicate product lines are not allowed.",
        );
      }
      seen.add(item.storeProductId);
    }

    try {
      const outcome = await db.$transaction(async (tx) => {
        // 1. Idempotency check
        const existingBill = await tx.bill.findUnique({
          where: {
            businessId_clientRequestId: {
              businessId,
              clientRequestId: input.clientRequestId,
            },
          },
          include: billInclude,
        });
        if (existingBill) {
          return { bill: existingBill, idempotent: true };
        }

        // 2. Load business GST flag and active store products scoped to this business only.
        const biz = await tx.business.findUniqueOrThrow({
          where: { id: businessId },
          select: { isGstRegistered: true },
        });
        const productIds = input.items.map((i) => i.storeProductId);
        const products = await tx.storeProduct.findMany({
          where: { id: { in: productIds }, businessId, isActive: true },
        });
        const productMap = new Map(products.map((p) => [p.id, p]));
        for (const item of input.items) {
          if (!productMap.has(item.storeProductId)) {
            throw new BillingError(
              404,
              "NOT_FOUND",
              "One or more selected products are unavailable.",
            );
          }
        }

        // 3. Server-side Decimal pricing & proportional discount allocation.
        const rawLineTotals = input.items.map((item) => {
          const p = productMap.get(item.storeProductId)!;
          return p.sellingPrice.mul(item.qty).toDecimalPlaces(2, HALF_UP);
        });
        const subtotal = rawLineTotals.reduce((acc, v) => acc.plus(v), ZERO);

        if (input.discountAmount.gt(subtotal)) {
          throw new BillingError(
            400,
            "INVALID_INPUT",
            "Discount cannot exceed the subtotal.",
          );
        }

        const lineDiscounts = allocateDiscounts(
          rawLineTotals,
          input.discountAmount,
          subtotal,
        );

        let taxableValue = ZERO;
        let totalGst = ZERO;
        let grandTotal = ZERO;

        const preparedItems = input.items.map((item, idx) => {
          const p = productMap.get(item.storeProductId)!;
          const lineDiscount = lineDiscounts[idx];
          const netBeforeTaxRule = rawLineTotals[idx].minus(lineDiscount);

          let lineBase: Prisma.Decimal;
          let lineGst: Prisma.Decimal;
          let lineTotal: Prisma.Decimal;

          if (p.priceIsTaxInclusive) {
            lineTotal = netBeforeTaxRule;
            lineBase = lineTotal
              .mul(HUNDRED)
              .div(HUNDRED.plus(p.gstRatePct))
              .toDecimalPlaces(2, HALF_UP);
            lineGst = lineTotal.minus(lineBase);
          } else {
            lineBase = netBeforeTaxRule;
            lineGst = lineBase
              .mul(p.gstRatePct)
              .div(HUNDRED)
              .toDecimalPlaces(2, HALF_UP);
            lineTotal = lineBase.plus(lineGst);
          }

          taxableValue = taxableValue.plus(lineBase);
          totalGst = totalGst.plus(lineGst);
          grandTotal = grandTotal.plus(lineTotal);

          return {
            product: p,
            qty: item.qty,
            lineDiscount,
            lineBase,
            lineGst,
            lineTotal,
          };
        });

        // 4. Validate payments & cash tendered / Udhaar customer requirements.
        const paymentTotal = input.payments.reduce(
          (acc, p) => acc.plus(p.amount),
          ZERO,
        );

        if (grandTotal.isZero()) {
          if (input.payments.length > 0) {
            throw new BillingError(
              400,
              "PAYMENT_MISMATCH",
              "Zero-total bills cannot have payment rows.",
            );
          }
        } else {
          if (input.payments.length === 0 || !paymentTotal.equals(grandTotal)) {
            throw new BillingError(
              400,
              "PAYMENT_MISMATCH",
              `Payments total (₹${paymentTotal.toFixed(2)}) must equal Grand Total (₹${grandTotal.toFixed(2)}).`,
            );
          }
        }

        const cashTotal = input.payments
          .filter((p) => p.method === "CASH")
          .reduce((acc, p) => acc.plus(p.amount), ZERO);
        const udhaarTotal = input.payments
          .filter((p) => p.method === "UDHAAR")
          .reduce((acc, p) => acc.plus(p.amount), ZERO);

        let cashTendered: Prisma.Decimal | null = null;
        let changeReturned: Prisma.Decimal | null = null;
        if (input.cashTendered !== undefined && input.cashTendered !== null) {
          if (cashTotal.isZero() && input.cashTendered.gt(0)) {
            throw new BillingError(
              400,
              "INVALID_CASH_TENDERED",
              "Cash received applies only when Cash payment is selected.",
            );
          }
          if (input.cashTendered.lt(cashTotal)) {
            throw new BillingError(
              400,
              "INVALID_CASH_TENDERED",
              "Cash received must be at least the Cash payment amount.",
            );
          }
          cashTendered = input.cashTendered;
          changeReturned = cashTotal.gt(0)
            ? input.cashTendered.minus(cashTotal)
            : ZERO;
        }

        if (udhaarTotal.gt(0) && !input.customerId) {
          throw new BillingError(
            400,
            "CUSTOMER_REQUIRED",
            "Select a customer to record an Udhaar payment.",
          );
        }

        if (input.customerId) {
          const customer = await tx.customer.findFirst({
            where: { id: input.customerId, businessId, isActive: true },
            select: { id: true },
          });
          if (!customer) {
            throw new BillingError(
              404,
              "NOT_FOUND",
              "Selected customer was not found.",
            );
          }
        }

        // 5. Atomic conditional stock deduction (prevents overselling).
        for (const line of preparedItems) {
          const updated = await tx.storeProduct.updateMany({
            where: {
              id: line.product.id,
              businessId,
              isActive: true,
              currentQty: { gte: line.qty },
            },
            data: { currentQty: { decrement: line.qty } },
          });
          if (updated.count === 0) {
            const latest = await tx.storeProduct.findFirst({
              where: { id: line.product.id, businessId },
              select: { name: true, currentQty: true, baseUnit: true },
            });
            const avail = latest
              ? `${formatTrimmed(latest.currentQty)} ${latest.baseUnit}`
              : "0";
            throw new BillingError(
              409,
              "INSUFFICIENT_STOCK",
              `Insufficient stock for ${line.product.name}. Available: ${avail}.`,
            );
          }
        }

        // 6. Atomic sequential bill number per business.
        const updatedBusiness = await tx.business.update({
          where: { id: businessId },
          data: { nextBillNumber: { increment: 1 } },
          select: { nextBillNumber: true },
        });
        const seq = updatedBusiness.nextBillNumber - 1;
        const billNumber = `INV-${String(seq).padStart(4, "0")}`;

        // 7. Create Bill + BillItems + BillPayments with paid/due status.
        const immediatePaid = grandTotal.minus(udhaarTotal);
        const paymentStatus: "PAID" | "PARTIAL" | "DUE" = udhaarTotal.isZero()
          ? "PAID"
          : immediatePaid.gt(ZERO)
            ? "PARTIAL"
            : "DUE";

        const bill = await tx.bill.create({
          data: {
            businessId,
            billNumber,
            clientRequestId: input.clientRequestId,
            customerId: input.customerId ?? null,
            status: "COMPLETED",
            subtotal,
            discountType: input.discountAmount.gt(0) ? "FLAT" : "NONE",
            discountAmount: input.discountAmount,
            taxableValue,
            totalGst,
            grandTotal,
            amountPaid: immediatePaid,
            amountDue: udhaarTotal,
            paymentStatus,
            cashTendered,
            changeReturned,
            note: input.note ?? null,
            createdByUserId: actorId,
            items: {
              create: preparedItems.map((line) => ({
                storeProductId: line.product.id,
                productNameSnapshot: line.product.name,
                brandSnapshot: line.product.brand,
                packLabelSnapshot: line.product.packLabel,
                baseUnitSnapshot: line.product.baseUnit,
                hsnCodeSnapshot: line.product.hsnCode,
                gstRatePctSnapshot: line.product.gstRatePct,
                priceIsTaxInclusiveSnapshot: line.product.priceIsTaxInclusive,
                unitPriceSnapshot: line.product.sellingPrice,
                unitCostSnapshot:
                  (line.product.avgUnitCost ?? line.product.lastPurchasePrice)
                    ?.toDecimalPlaces(2, HALF_UP) ?? null,
                qty: line.qty,
                lineDiscountAmount: line.lineDiscount,
                lineBaseAmount: line.lineBase,
                lineGstAmount: line.lineGst,
                lineTotal: line.lineTotal,
              })),
            },
            payments: {
              create: input.payments.map((p) => ({
                method: p.method,
                amount: p.amount,
                reference: p.reference ?? null,
              })),
            },
          },
          include: billInclude,
        });

        // 8. Append SALE stock movements.
        await tx.stockMovement.createMany({
          data: preparedItems.map((line) => ({
            businessId,
            storeProductId: line.product.id,
            deltaQty: line.qty.neg(),
            unitCost: line.product.lastPurchasePrice,
            costIsTaxInclusive:
              line.product.lastPurchasePrice !== null
                ? line.product.purchasePriceIsTaxInclusive
                : null,
            reason: "SALE" as const,
            note: billNumber,
            createdByUserId: actorId,
          })),
        });

        // 9. Update Udhaar customer ledger & balance atomically.
        if (udhaarTotal.gt(0) && input.customerId) {
          await tx.customerLedgerEntry.create({
            data: {
              businessId,
              customerId: input.customerId,
              billId: bill.id,
              entryType: "CREDIT_SALE",
              amount: udhaarTotal,
              paymentMethod: null,
              note: billNumber,
              createdByUserId: actorId,
            },
          });
          await tx.customer.update({
            where: { id: input.customerId },
            data: { currentBalance: { increment: udhaarTotal } },
          });
          const refreshedCustomer = await tx.customer.findUnique({
            where: { id: input.customerId },
            select: {
              id: true,
              name: true,
              phone: true,
              currentBalance: true,
            },
          });
          bill.customer = refreshedCustomer;
        }

        await tx.auditLog.create({
          data: {
            businessId,
            actorId,
            targetId: bill.id,
            action: "bill.created",
          },
        });

        // Double-entry SALE journal (only when grandTotal > 0).
        if (grandTotal.gt(ZERO)) {
          const debitByCode = new Map<string, Prisma.Decimal>();
          for (const p of input.payments) {
            const code = mapPaymentMethodToAccountCode(p.method);
            debitByCode.set(code, (debitByCode.get(code) ?? ZERO).plus(p.amount));
          }
          const saleLines: JournalLineInput[] = [];
          for (const [code, amt] of debitByCode.entries()) {
            saleLines.push({ accountCode: code, debit: amt, memo: billNumber });
          }
          if (biz.isGstRegistered && totalGst.gt(ZERO)) {
            saleLines.push({
              accountCode: "4010",
              credit: taxableValue,
              memo: billNumber,
            });
            saleLines.push({
              accountCode: "2100",
              credit: totalGst,
              memo: billNumber,
            });
          } else {
            saleLines.push({
              accountCode: "4010",
              credit: grandTotal,
              memo: billNumber,
            });
          }
          await postJournalEntry(tx, {
            businessId,
            entryDate: bill.createdAt,
            sourceType: "SALE",
            sourceId: bill.id,
            description: `Sale ${billNumber}`,
            createdByUserId: actorId,
            lines: saleLines,
          });
        }

        // Double-entry COGS journal using moving weighted-average cost.
        let totalCogs = ZERO;
        for (const line of preparedItems) {
          const unitCost =
            line.product.avgUnitCost ?? line.product.lastPurchasePrice;
          if (unitCost && unitCost.gt(ZERO)) {
            totalCogs = totalCogs.plus(
              unitCost.mul(line.qty).toDecimalPlaces(2, HALF_UP),
            );
          }
        }
        if (totalCogs.gt(ZERO)) {
          await postJournalEntry(tx, {
            businessId,
            entryDate: bill.createdAt,
            sourceType: "COGS",
            sourceId: bill.id,
            description: `COGS ${billNumber}`,
            createdByUserId: actorId,
            lines: [
              { accountCode: "5010", debit: totalCogs, memo: billNumber },
              { accountCode: "1200", credit: totalCogs, memo: billNumber },
            ],
          });
        }

        return { bill, idempotent: false };
      });

      send(
        res,
        formatBillDetail(outcome.bill, role, outcome.idempotent, role),
        outcome.idempotent ? 200 : 201,
      );
    } catch (err) {
      if (err instanceof BillingError) {
        return fail(res, err.status, err.code, err.message);
      }
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        const existing = await db.bill.findUnique({
          where: {
            businessId_clientRequestId: {
              businessId,
              clientRequestId: input.clientRequestId,
            },
          },
          include: billInclude,
        });
        if (existing) {
          return send(res, formatBillDetail(existing, role, true), 200);
        }
      }
      throw err;
    }
  });

  router.get("/:id/bills", async (req, res) => {
    const query = billListQuery.parse(req.query);
    const businessId = res.locals.member.businessId as string;
    const actorId = res.locals.userId as string;
    const role = res.locals.member.role as Role;

    const where: Prisma.BillWhereInput = { businessId };
    if (role === "EMPLOYEE") {
      // Staff strictly see only their own bills from today (IST).
      const start = istDayStart();
      const end = new Date(start.getTime() + 86400000);
      where.createdByUserId = actorId;
      where.createdAt = { gte: start, lt: end };
    } else {
      const range = buildIstRangeFilter(query.from, query.to);
      if (range.error) return fail(res, 400, "INVALID_INPUT", range.error);
      if (range.filter) where.createdAt = range.filter;
      if (query.staffId) where.createdByUserId = query.staffId;
    }

    if (query.paymentStatus) where.paymentStatus = query.paymentStatus;
    if (query.method) where.payments = { some: { method: query.method } };
    if (query.q) {
      where.OR = [
        { billNumber: { contains: query.q, mode: "insensitive" } },
        { customer: { name: { contains: query.q, mode: "insensitive" } } },
        { customer: { phone: { contains: query.q, mode: "insensitive" } } },
        { createdBy: { name: { contains: query.q, mode: "insensitive" } } },
      ];
    }

    const skip = (query.page - 1) * query.limit;
    const [total, pagedBills, summaryBills, members] = await Promise.all([
      db.bill.count({ where }),
      db.bill.findMany({
        where,
        include: {
          customer: { select: { id: true, name: true, phone: true } },
          createdBy: { select: { id: true, name: true } },
          payments: { select: { method: true, amount: true } },
          _count: { select: { items: true } },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take: query.limit,
      }),
      db.bill.findMany({
        where,
        select: {
          grandTotal: true,
          amountPaid: true,
          amountDue: true,
          totalGst: true,
          items:
            role === "EMPLOYEE"
              ? false
              : {
                  select: {
                    lineBaseAmount: true,
                    unitCostSnapshot: true,
                    qty: true,
                  },
                },
        },
      }),
      db.businessMember.findMany({
        where: { businessId },
        select: { userId: true, role: true },
      }),
    ]);

    const roleMap = new Map<string, Role>(
      members.map((m) => [m.userId, m.role]),
    );

    let totalBilled = ZERO;
    let totalCollected = ZERO;
    let totalDue = ZERO;
    let totalGst = ZERO;
    let margin = ZERO;
    let marginPartial = false;

    for (const b of summaryBills) {
      totalBilled = totalBilled.plus(b.grandTotal);
      totalCollected = totalCollected.plus(b.amountPaid);
      totalDue = totalDue.plus(b.amountDue);
      totalGst = totalGst.plus(b.totalGst);
      if (role !== "EMPLOYEE" && "items" in b && Array.isArray(b.items)) {
        for (const item of b.items) {
          if (item.unitCostSnapshot === null) {
            marginPartial = true;
            continue;
          }
          const cost = item.unitCostSnapshot
            .mul(item.qty)
            .toDecimalPlaces(2, HALF_UP);
          margin = margin.plus(item.lineBaseAmount.minus(cost));
        }
      }
    }

    const summaryBase = {
      billCount: summaryBills.length,
      totalBilled: totalBilled.toFixed(2),
      totalCollected: totalCollected.toFixed(2),
      totalDue: totalDue.toFixed(2),
      totalGst: totalGst.toFixed(2),
    };

    send(res, {
      bills: pagedBills.map((b) => ({
        id: b.id,
        billNumber: b.billNumber,
        status: b.status,
        grandTotal: b.grandTotal.toFixed(2),
        amountPaid: b.amountPaid.toFixed(2),
        amountDue: b.amountDue.toFixed(2),
        paymentStatus: b.paymentStatus,
        discountAmount: b.discountAmount.toFixed(2),
        itemCount: b._count.items,
        createdAt: b.createdAt,
        customer: b.customer,
        createdBy: b.createdBy,
        billedBy: {
          id: b.createdBy.id,
          name: b.createdBy.name,
          role: roleMap.get(b.createdByUserId) ?? "EMPLOYEE",
        },
        paymentMethods: Array.from(new Set(b.payments.map((p) => p.method))),
        payments: b.payments.map((p) => ({
          method: p.method,
          amount: p.amount.toFixed(2),
        })),
      })),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
      summary:
        role === "EMPLOYEE"
          ? summaryBase
          : { ...summaryBase, estimatedMargin: margin.toFixed(2), marginPartial },
    });
  });

  router.get("/:id/bills/:billId", async (req, res) => {
    const billId = z.uuid().parse(req.params.billId);
    const businessId = res.locals.member.businessId as string;
    const actorId = res.locals.userId as string;
    const role = res.locals.member.role as Role;

    const where: Prisma.BillWhereInput = { id: billId, businessId };
    if (role === "EMPLOYEE") {
      const start = istDayStart();
      const end = new Date(start.getTime() + 86400000);
      where.createdByUserId = actorId;
      where.createdAt = { gte: start, lt: end };
    }

    const bill = await db.bill.findFirst({
      where,
      include: billInclude,
    });
    if (!bill) return fail(res, 404, "NOT_FOUND");
    const creatorMember = await db.businessMember.findUnique({
      where: {
        businessId_userId: { businessId, userId: bill.createdByUserId },
      },
      select: { role: true },
    });
    send(
      res,
      formatBillDetail(bill, role, false, creatorMember?.role ?? "EMPLOYEE"),
    );
  });

  router.post("/:id/bills/:billId/collect", async (req, res) => {
    const billId = z.uuid().parse(req.params.billId);
    const input = billCollectSchema.parse(req.body);
    const businessId = res.locals.member.businessId as string;
    const actorId = res.locals.userId as string;

    try {
      const outcome = await db.$transaction(async (tx) => {
        const bill = await tx.bill.findFirst({
          where: { id: billId, businessId },
          select: { id: true, status: true, customerId: true },
        });
        if (!bill) {
          throw new BillingError(404, "NOT_FOUND", "Invoice not found.");
        }
        if (bill.status !== "COMPLETED") {
          throw new BillingError(
            409,
            "BILL_NOT_COLLECTIBLE",
            "Only completed bills can accept payments.",
          );
        }
        if (!bill.customerId) {
          throw new BillingError(
            400,
            "NO_CUSTOMER",
            "This bill has no linked customer account.",
          );
        }
        return recordCustomerPaymentAndSettleBills(tx, {
          businessId,
          customerId: bill.customerId,
          actorId,
          clientRequestId: input.clientRequestId,
          amount: input.amount,
          paymentMethod: input.paymentMethod,
          note: input.note ?? null,
          targetBillId: bill.id,
        });
      });

      send(
        res,
        {
          idempotent: outcome.idempotent,
          customer: {
            ...outcome.customer,
            currentBalance: outcome.customer.currentBalance.toFixed(2),
          },
          entry: {
            id: outcome.entry.id,
            entryType: outcome.entry.entryType,
            amount: outcome.entry.amount.toFixed(2),
            paymentMethod: outcome.entry.paymentMethod,
            note: outcome.entry.note,
            billId: outcome.entry.billId,
            billNumber: null,
            createdBy: outcome.entry.createdBy,
            createdAt: outcome.entry.createdAt,
          },
          settledBills: outcome.settledBills,
        },
        outcome.idempotent ? 200 : 201,
      );
    } catch (err) {
      if (err instanceof BillingError) {
        return fail(res, err.status, err.code, err.message);
      }
      throw err;
    }
  });
}
