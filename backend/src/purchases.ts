import { Router, type RequestHandler } from "express";
import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { fail, send } from "./http.js";
import {
  computeWeightedAvgCost,
  mapPaymentMethodToAccountCode,
  postJournalEntry,
  type JournalLineInput,
} from "./accounting.js";
import { buildIstRangeFilter, parseIstDateBound } from "./invoices.js";

const ZERO = new Prisma.Decimal(0);
const HUNDRED = new Prisma.Decimal(100);
const HALF_UP = Prisma.Decimal.ROUND_HALF_UP;

function parseDec(
  maxDecimals: number,
  opts: { strictPositive?: boolean; max?: number } = {},
) {
  return z.union([z.string(), z.number()]).transform((v, ctx) => {
    const s =
      typeof v === "number" ? (Number.isFinite(v) ? String(v) : "") : v.trim();
    if (!/^\d+(\.\d+)?$/.test(s)) {
      ctx.addIssue({ code: "custom", message: "Invalid decimal" });
      return z.NEVER;
    }
    const frac = s.split(".")[1];
    if (frac && frac.length > maxDecimals) {
      ctx.addIssue({ code: "custom", message: "Too many decimal places" });
      return z.NEVER;
    }
    const d = new Prisma.Decimal(s);
    if (opts.strictPositive && !d.gt(ZERO)) {
      ctx.addIssue({ code: "custom", message: "Must be positive" });
      return z.NEVER;
    }
    if (opts.max !== undefined && d.gt(opts.max)) {
      ctx.addIssue({ code: "custom", message: "Exceeds max" });
      return z.NEVER;
    }
    return d;
  });
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => (s === "" ? null : s))
    .nullable()
    .optional();

const supplierCreateSchema = z.strictObject({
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
  gstin: optionalText(15),
  address: optionalText(500),
});

const supplierPatchSchema = z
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
    gstin: optionalText(15),
    address: optionalText(500),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0);

const supplierPaymentSchema = z.strictObject({
  clientRequestId: z.string().trim().min(8).max(120),
  amount: parseDec(2, { strictPositive: true, max: 9999999999 }),
  paymentMethod: z.enum(["CASH", "UPI", "DEBIT_CARD", "CREDIT_CARD"]),
  purchaseId: z.uuid().optional(),
  note: optionalText(500),
});

const createPurchaseSchema = z.strictObject({
  clientRequestId: z.string().trim().min(8).max(120),
  supplierId: z.uuid().nullable().optional(),
  supplierInvoiceNo: optionalText(80),
  purchaseDate: z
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
    .optional(),
  items: z
    .array(
      z.strictObject({
        storeProductId: z.uuid(),
        qty: parseDec(3, { strictPositive: true, max: 999999999 }),
        unitCost: parseDec(4, { strictPositive: true, max: 9999999999 }),
        costIsTaxInclusive: z.boolean().default(false),
        gstRatePct: parseDec(2, { max: 100 }).default(ZERO),
        expiryDate: z
          .string()
          .trim()
          .transform((s, ctx) => {
            if (!s) return null;
            const d = new Date(s);
            if (Number.isNaN(d.getTime())) {
              ctx.addIssue({ code: "custom", message: "Invalid expiry date" });
              return z.NEVER;
            }
            return d;
          })
          .nullable()
          .optional(),
      }),
    )
    .min(1)
    .max(200),
  freightAmount: parseDec(2, { max: 9999999999 }).default(ZERO),
  payments: z
    .array(
      z.strictObject({
        method: z.enum(["CASH", "UPI", "DEBIT_CARD", "CREDIT_CARD", "CREDIT"]),
        amount: parseDec(2, { strictPositive: true, max: 9999999999 }),
        reference: optionalText(100),
      }),
    )
    .min(1)
    .max(20),
  note: optionalText(500),
});

class PurchaseError extends Error {
  constructor(
    public status: number,
    public code: string,
    message?: string,
  ) {
    super(message ?? code);
  }
}

function allocateFreight(
  basisAmounts: Prisma.Decimal[],
  freightTotal: Prisma.Decimal,
): Prisma.Decimal[] {
  const n = basisAmounts.length;
  const allocated = basisAmounts.map(() => ZERO);
  const sumBasis = basisAmounts.reduce((acc, v) => acc.plus(v), ZERO);
  if (freightTotal.isZero() || sumBasis.isZero() || n === 0) return allocated;

  let remaining = freightTotal;
  for (let i = 0; i < n - 1; i++) {
    const share = freightTotal
      .mul(basisAmounts[i])
      .div(sumBasis)
      .toDecimalPlaces(2, HALF_UP);
    allocated[i] = share;
    remaining = remaining.minus(share);
  }
  allocated[n - 1] = remaining;
  return allocated;
}

const purchaseInclude = {
  supplier: {
    select: { id: true, name: true, phone: true, currentPayable: true },
  },
  createdBy: { select: { id: true, name: true } },
  items: { orderBy: { id: "asc" as const } },
  payments: { orderBy: { createdAt: "asc" as const } },
  settlements: {
    include: {
      supplierLedgerEntry: {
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

type FullPurchase = Prisma.PurchaseGetPayload<{
  include: typeof purchaseInclude;
}>;

function formatTrimmed(d: Prisma.Decimal): string {
  const s = d.toString();
  return s.includes(".") ? s.replace(/\.?0+$/, "") : s;
}

function formatPurchaseDetail(p: FullPurchase, idempotent = false) {
  return {
    idempotent,
    id: p.id,
    businessId: p.businessId,
    purchaseNumber: p.purchaseNumber,
    clientRequestId: p.clientRequestId,
    supplierInvoiceNo: p.supplierInvoiceNo,
    purchaseDate: p.purchaseDate,
    status: p.status,
    paymentStatus: p.paymentStatus,
    subtotalExTax: p.subtotalExTax.toFixed(2),
    totalInputGst: p.totalInputGst.toFixed(2),
    freightAmount: p.freightAmount.toFixed(2),
    grandTotal: p.grandTotal.toFixed(2),
    amountPaid: p.amountPaid.toFixed(2),
    amountDue: p.amountDue.toFixed(2),
    note: p.note,
    createdAt: p.createdAt,
    createdBy: p.createdBy,
    supplier: p.supplier
      ? {
          id: p.supplier.id,
          name: p.supplier.name,
          phone: p.supplier.phone,
          currentPayable: p.supplier.currentPayable.toFixed(2),
        }
      : null,
    items: p.items.map((item) => ({
      id: item.id,
      storeProductId: item.storeProductId,
      productNameSnapshot: item.productNameSnapshot,
      qty: formatTrimmed(item.qty),
      unitCostEntered: item.unitCostEntered.toFixed(4),
      costIsTaxInclusive: item.costIsTaxInclusive,
      gstRatePct: formatTrimmed(item.gstRatePct),
      taxableLineAmount: item.taxableLineAmount.toFixed(2),
      gstLineAmount: item.gstLineAmount.toFixed(2),
      allocatedFreight: item.allocatedFreight.toFixed(2),
      landedUnitCost: item.landedUnitCost.toFixed(4),
      lineTotal: item.lineTotal.toFixed(2),
      expiryDate: item.expiryDate,
    })),
    payments: p.payments.map((pay) => ({
      id: pay.id,
      method: pay.method,
      amount: pay.amount.toFixed(2),
      reference: pay.reference,
      createdAt: pay.createdAt,
    })),
    settlements: p.settlements.map((s) => ({
      id: s.id,
      amount: s.amount.toFixed(2),
      createdAt: s.createdAt,
      paymentMethod: s.supplierLedgerEntry.paymentMethod,
      note: s.supplierLedgerEntry.note,
      paidAt: s.supplierLedgerEntry.createdAt,
      paidBy: s.supplierLedgerEntry.createdBy,
    })),
  };
}

export function attachPurchaseRoutes(
  router: Router,
  db: PrismaClient,
  manager: RequestHandler,
) {
  // --- Suppliers ---
  router.get("/:id/suppliers", manager, async (req, res) => {
    const query = z
      .strictObject({
        q: z.string().trim().max(100).optional(),
        hasPayable: z.enum(["true", "false"]).optional(),
      })
      .parse(req.query);
    const businessId = res.locals.member.businessId as string;

    const where: Prisma.SupplierWhereInput = { businessId, isActive: true };
    if (query.hasPayable === "true") where.currentPayable = { gt: ZERO };
    if (query.q) {
      where.OR = [
        { name: { contains: query.q, mode: "insensitive" } },
        { phone: { contains: query.q, mode: "insensitive" } },
        { gstin: { contains: query.q, mode: "insensitive" } },
      ];
    }

    const [suppliers, allOwed] = await Promise.all([
      db.supplier.findMany({
        where,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        take: 100,
      }),
      db.supplier.findMany({
        where: { businessId, isActive: true, currentPayable: { gt: ZERO } },
        select: { currentPayable: true },
      }),
    ]);

    const totalPayable = allOwed.reduce(
      (acc, s) => acc.plus(s.currentPayable),
      ZERO,
    );

    send(res, {
      suppliers: suppliers.map((s) => ({
        id: s.id,
        name: s.name,
        phone: s.phone,
        gstin: s.gstin,
        address: s.address,
        currentPayable: s.currentPayable.toFixed(2),
        isActive: s.isActive,
      })),
      summary: {
        totalPayable: totalPayable.toFixed(2),
        creditorsCount: allOwed.length,
      },
    });
  });

  router.post("/:id/suppliers", manager, async (req, res) => {
    const input = supplierCreateSchema.parse(req.body);
    const businessId = res.locals.member.businessId as string;
    const supplier = await db.supplier.create({
      data: {
        businessId,
        name: input.name,
        phone: input.phone ?? null,
        gstin: input.gstin ? input.gstin.toUpperCase() : null,
        address: input.address ?? null,
      },
    });
    send(
      res,
      {
        id: supplier.id,
        name: supplier.name,
        phone: supplier.phone,
        gstin: supplier.gstin,
        address: supplier.address,
        currentPayable: supplier.currentPayable.toFixed(2),
        isActive: supplier.isActive,
      },
      201,
    );
  });

  router.get("/:id/suppliers/:supplierId", manager, async (req, res) => {
    const supplierId = z.uuid().parse(req.params.supplierId);
    const businessId = res.locals.member.businessId as string;
    const supplier = await db.supplier.findFirst({
      where: { id: supplierId, businessId },
    });
    if (!supplier) return fail(res, 404, "NOT_FOUND");
    const ledger = await db.supplierLedgerEntry.findMany({
      where: { businessId, supplierId },
      include: {
        purchase: { select: { purchaseNumber: true } },
        createdBy: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    send(res, {
      supplier: {
        id: supplier.id,
        name: supplier.name,
        phone: supplier.phone,
        gstin: supplier.gstin,
        address: supplier.address,
        currentPayable: supplier.currentPayable.toFixed(2),
        isActive: supplier.isActive,
      },
      ledger: ledger.map((e) => ({
        id: e.id,
        entryType: e.entryType,
        amount: e.amount.toFixed(2),
        paymentMethod: e.paymentMethod,
        note: e.note,
        purchaseId: e.purchaseId,
        purchaseNumber: e.purchase?.purchaseNumber ?? null,
        createdBy: e.createdBy,
        createdAt: e.createdAt,
      })),
    });
  });

  router.patch("/:id/suppliers/:supplierId", manager, async (req, res) => {
    const supplierId = z.uuid().parse(req.params.supplierId);
    const input = supplierPatchSchema.parse(req.body);
    const businessId = res.locals.member.businessId as string;
    try {
      const updated = await db.$transaction(async (tx) => {
        const existing = await tx.supplier.findFirst({
          where: { id: supplierId, businessId },
        });
        if (!existing) throw new PurchaseError(404, "NOT_FOUND");
        if (input.isActive === false && existing.currentPayable.gt(ZERO)) {
          throw new PurchaseError(
            409,
            "SUPPLIER_HAS_PAYABLE",
            `Clear pending payable of ₹${existing.currentPayable.toFixed(2)} before deactivating.`,
          );
        }
        return tx.supplier.update({
          where: { id: supplierId },
          data: {
            ...input,
            gstin:
              input.gstin !== undefined
                ? input.gstin?.toUpperCase() ?? null
                : undefined,
          },
        });
      });
      send(res, {
        id: updated.id,
        name: updated.name,
        phone: updated.phone,
        gstin: updated.gstin,
        address: updated.address,
        currentPayable: updated.currentPayable.toFixed(2),
        isActive: updated.isActive,
      });
    } catch (err) {
      if (err instanceof PurchaseError) {
        return fail(res, err.status, err.code, err.message);
      }
      throw err;
    }
  });

  router.post(
    "/:id/suppliers/:supplierId/payments",
    manager,
    async (req, res) => {
      const supplierId = z.uuid().parse(req.params.supplierId);
      const input = supplierPaymentSchema.parse(req.body);
      const businessId = res.locals.member.businessId as string;
      const actorId = res.locals.userId as string;

      try {
        const outcome = await db.$transaction(async (tx) => {
          const existing = await tx.supplierLedgerEntry.findUnique({
            where: {
              businessId_clientRequestId: {
                businessId,
                clientRequestId: input.clientRequestId,
              },
            },
            include: {
              supplier: true,
              createdBy: { select: { id: true, name: true } },
              settlements: {
                include: {
                  purchase: {
                    select: {
                      id: true,
                      purchaseNumber: true,
                      paymentStatus: true,
                      amountDue: true,
                    },
                  },
                },
              },
            },
          });
          if (existing) {
            return {
              idempotent: true,
              supplier: existing.supplier,
              entry: existing,
              settledPurchases: existing.settlements.map((s) => ({
                purchaseId: s.purchase.id,
                purchaseNumber: s.purchase.purchaseNumber,
                allocatedAmount: s.amount.toFixed(2),
                newPaymentStatus: s.purchase.paymentStatus,
                newAmountDue: s.purchase.amountDue.toFixed(2),
              })),
            };
          }

          const supplier = await tx.supplier.findFirst({
            where: { id: supplierId, businessId, isActive: true },
          });
          if (!supplier) throw new PurchaseError(404, "NOT_FOUND");

          if (input.purchaseId) {
            const p = await tx.purchase.findFirst({
              where: {
                id: input.purchaseId,
                businessId,
                supplierId,
                status: "COMPLETED",
              },
              select: { id: true },
            });
            if (!p) {
              throw new PurchaseError(
                404,
                "NOT_FOUND",
                "Target purchase not found for this supplier.",
              );
            }
          }

          const dec = await tx.supplier.updateMany({
            where: {
              id: supplierId,
              businessId,
              isActive: true,
              currentPayable: { gte: input.amount },
            },
            data: { currentPayable: { decrement: input.amount } },
          });
          if (dec.count === 0) {
            const latest = await tx.supplier.findFirst({
              where: { id: supplierId, businessId },
              select: { currentPayable: true },
            });
            throw new PurchaseError(
              409,
              "OVERPAYMENT",
              `Payment exceeds payable balance of ₹${(latest?.currentPayable ?? ZERO).toFixed(2)}.`,
            );
          }

          const updatedSupplier = await tx.supplier.findUniqueOrThrow({
            where: { id: supplierId },
          });

          const entry = await tx.supplierLedgerEntry.create({
            data: {
              businessId,
              supplierId,
              purchaseId: input.purchaseId ?? null,
              clientRequestId: input.clientRequestId,
              entryType: "PAYMENT_MADE",
              amount: input.amount,
              paymentMethod: input.paymentMethod,
              note: input.note ?? null,
              createdByUserId: actorId,
            },
            include: { createdBy: { select: { id: true, name: true } } },
          });

          const openPurchases = await tx.purchase.findMany({
            where: {
              businessId,
              supplierId,
              status: "COMPLETED",
              amountDue: { gt: ZERO },
            },
            orderBy: [{ purchaseDate: "asc" }, { id: "asc" }],
            select: {
              id: true,
              purchaseNumber: true,
              amountPaid: true,
              amountDue: true,
            },
          });

          const ordered = input.purchaseId
            ? [
                ...openPurchases.filter((p) => p.id === input.purchaseId),
                ...openPurchases.filter((p) => p.id !== input.purchaseId),
              ]
            : openPurchases;

          let remaining = input.amount;
          const settledPurchases: Array<{
            purchaseId: string;
            purchaseNumber: string;
            allocatedAmount: string;
            newPaymentStatus: "PAID" | "PARTIAL" | "DUE";
            newAmountDue: string;
          }> = [];

          for (const p of ordered) {
            if (!remaining.gt(ZERO)) break;
            const alloc = Prisma.Decimal.min(remaining, p.amountDue);
            const newPaid = p.amountPaid.plus(alloc);
            const newDue = p.amountDue.minus(alloc);
            const newStatus: "PAID" | "PARTIAL" | "DUE" = newDue.isZero()
              ? "PAID"
              : newPaid.gt(ZERO)
                ? "PARTIAL"
                : "DUE";
            await tx.purchaseSettlement.create({
              data: {
                businessId,
                purchaseId: p.id,
                supplierLedgerEntryId: entry.id,
                amount: alloc,
              },
            });
            await tx.purchase.update({
              where: { id: p.id },
              data: {
                amountPaid: newPaid,
                amountDue: newDue,
                paymentStatus: newStatus,
              },
            });
            settledPurchases.push({
              purchaseId: p.id,
              purchaseNumber: p.purchaseNumber,
              allocatedAmount: alloc.toFixed(2),
              newPaymentStatus: newStatus,
              newAmountDue: newDue.toFixed(2),
            });
            remaining = remaining.minus(alloc);
          }

          await postJournalEntry(tx, {
            businessId,
            entryDate: new Date(),
            sourceType: "SUPPLIER_PAYMENT",
            sourceId: entry.id,
            description: `Supplier payment to ${updatedSupplier.name}`,
            createdByUserId: actorId,
            lines: [
              { accountCode: "2010", debit: input.amount },
              {
                accountCode: mapPaymentMethodToAccountCode(input.paymentMethod),
                credit: input.amount,
              },
            ],
          });

          await tx.auditLog.create({
            data: {
              businessId,
              actorId,
              targetId: supplierId,
              action: "supplier.payment_made",
            },
          });

          return {
            idempotent: false,
            supplier: updatedSupplier,
            entry,
            settledPurchases,
          };
        });

        send(
          res,
          {
            idempotent: outcome.idempotent,
            supplier: {
              id: outcome.supplier.id,
              name: outcome.supplier.name,
              currentPayable: outcome.supplier.currentPayable.toFixed(2),
            },
            entry: {
              id: outcome.entry.id,
              entryType: outcome.entry.entryType,
              amount: outcome.entry.amount.toFixed(2),
              paymentMethod: outcome.entry.paymentMethod,
              note: outcome.entry.note,
              createdBy: outcome.entry.createdBy,
              createdAt: outcome.entry.createdAt,
            },
            settledPurchases: outcome.settledPurchases,
          },
          outcome.idempotent ? 200 : 201,
        );
      } catch (err) {
        if (err instanceof PurchaseError) {
          return fail(res, err.status, err.code, err.message);
        }
        throw err;
      }
    },
  );

  // --- Purchases ---
  router.get("/:id/purchases", manager, async (req, res) => {
    const query = z
      .strictObject({
        from: z.string().trim().max(40).optional(),
        to: z.string().trim().max(40).optional(),
        supplierId: z.uuid().optional(),
        paymentStatus: z.enum(["PAID", "PARTIAL", "DUE"]).optional(),
        q: z.string().trim().max(100).optional(),
      })
      .parse(req.query);
    const businessId = res.locals.member.businessId as string;

    const range = buildIstRangeFilter(query.from, query.to);
    if (range.error) return fail(res, 400, "INVALID_INPUT", range.error);

    const where: Prisma.PurchaseWhereInput = { businessId };
    if (range.filter) where.purchaseDate = range.filter;
    if (query.supplierId) where.supplierId = query.supplierId;
    if (query.paymentStatus) where.paymentStatus = query.paymentStatus;
    if (query.q) {
      where.OR = [
        { purchaseNumber: { contains: query.q, mode: "insensitive" } },
        { supplierInvoiceNo: { contains: query.q, mode: "insensitive" } },
        { supplier: { name: { contains: query.q, mode: "insensitive" } } },
      ];
    }

    const purchases = await db.purchase.findMany({
      where,
      include: {
        supplier: { select: { id: true, name: true } },
        createdBy: { select: { id: true, name: true } },
        payments: { select: { method: true, amount: true } },
      },
      orderBy: [{ purchaseDate: "desc" }, { createdAt: "desc" }],
      take: 100,
    });

    send(
      res,
      purchases.map((p) => ({
        id: p.id,
        purchaseNumber: p.purchaseNumber,
        supplierInvoiceNo: p.supplierInvoiceNo,
        purchaseDate: p.purchaseDate,
        paymentStatus: p.paymentStatus,
        grandTotal: p.grandTotal.toFixed(2),
        amountPaid: p.amountPaid.toFixed(2),
        amountDue: p.amountDue.toFixed(2),
        supplier: p.supplier,
        createdBy: p.createdBy,
        paymentMethods: Array.from(new Set(p.payments.map((x) => x.method))),
      })),
    );
  });

  router.get("/:id/purchases/:purchaseId", manager, async (req, res) => {
    const purchaseId = z.uuid().parse(req.params.purchaseId);
    const businessId = res.locals.member.businessId as string;
    const purchase = await db.purchase.findFirst({
      where: { id: purchaseId, businessId },
      include: purchaseInclude,
    });
    if (!purchase) return fail(res, 404, "NOT_FOUND");
    send(res, formatPurchaseDetail(purchase));
  });

  router.post("/:id/purchases", manager, async (req, res) => {
    const input = createPurchaseSchema.parse(req.body);
    const businessId = res.locals.member.businessId as string;
    const actorId = res.locals.userId as string;
    const purchaseDate = input.purchaseDate ?? new Date();

    try {
      const outcome = await db.$transaction(async (tx) => {
        const existing = await tx.purchase.findUnique({
          where: {
            businessId_clientRequestId: {
              businessId,
              clientRequestId: input.clientRequestId,
            },
          },
          include: purchaseInclude,
        });
        if (existing) return { purchase: existing, idempotent: true };

        const biz = await tx.business.findUniqueOrThrow({
          where: { id: businessId },
          select: { isGstRegistered: true },
        });

        const productIds = Array.from(
          new Set(input.items.map((i) => i.storeProductId)),
        );
        const products = await tx.storeProduct.findMany({
          where: { id: { in: productIds }, businessId },
        });
        const productMap = new Map(products.map((p) => [p.id, p]));
        for (const item of input.items) {
          if (!productMap.has(item.storeProductId)) {
            throw new PurchaseError(
              404,
              "NOT_FOUND",
              "One or more store products were not found.",
            );
          }
        }

        // Compute line taxable, GST, and line total.
        const rawLines = input.items.map((item) => {
          const p = productMap.get(item.storeProductId)!;
          let taxableLine: Prisma.Decimal;
          let gstLine: Prisma.Decimal;
          let lineTotal: Prisma.Decimal;
          if (item.costIsTaxInclusive) {
            lineTotal = item.unitCost
              .mul(item.qty)
              .toDecimalPlaces(2, HALF_UP);
            taxableLine = lineTotal
              .mul(HUNDRED)
              .div(HUNDRED.plus(item.gstRatePct))
              .toDecimalPlaces(2, HALF_UP);
            gstLine = lineTotal.minus(taxableLine);
          } else {
            taxableLine = item.unitCost
              .mul(item.qty)
              .toDecimalPlaces(2, HALF_UP);
            gstLine = taxableLine
              .mul(item.gstRatePct)
              .div(HUNDRED)
              .toDecimalPlaces(2, HALF_UP);
            lineTotal = taxableLine.plus(gstLine);
          }
          return {
            item,
            product: p,
            taxableLine,
            gstLine,
            lineTotal,
          };
        });

        const freights = allocateFreight(
          rawLines.map((l) => l.taxableLine),
          input.freightAmount,
        );

        let subtotalExTax = ZERO;
        let totalInputGst = ZERO;
        let grandTotal = ZERO;

        const prepared = rawLines.map((l, idx) => {
          const allocatedFreight = freights[idx];
          const invCostTotal = biz.isGstRegistered
            ? l.taxableLine.plus(allocatedFreight)
            : l.lineTotal.plus(allocatedFreight);
          const landedUnitCost = invCostTotal
            .div(l.item.qty)
            .toDecimalPlaces(4, HALF_UP);

          subtotalExTax = subtotalExTax.plus(l.taxableLine);
          totalInputGst = totalInputGst.plus(l.gstLine);
          grandTotal = grandTotal.plus(l.lineTotal);

          return {
            ...l,
            allocatedFreight,
            landedUnitCost,
          };
        });
        grandTotal = grandTotal.plus(input.freightAmount);

        const paymentTotal = input.payments.reduce(
          (acc, p) => acc.plus(p.amount),
          ZERO,
        );
        if (!paymentTotal.equals(grandTotal)) {
          throw new PurchaseError(
            400,
            "PAYMENT_MISMATCH",
            `Payments total (₹${paymentTotal.toFixed(2)}) must equal Grand Total (₹${grandTotal.toFixed(2)}).`,
          );
        }

        const creditTotal = input.payments
          .filter((p) => p.method === "CREDIT")
          .reduce((acc, p) => acc.plus(p.amount), ZERO);
        const immediatePaid = grandTotal.minus(creditTotal);

        if (creditTotal.gt(ZERO) && !input.supplierId) {
          throw new PurchaseError(
            400,
            "SUPPLIER_REQUIRED",
            "Select a supplier for Credit purchases.",
          );
        }
        if (input.supplierId) {
          const supplier = await tx.supplier.findFirst({
            where: { id: input.supplierId, businessId, isActive: true },
            select: { id: true },
          });
          if (!supplier) {
            throw new PurchaseError(404, "NOT_FOUND", "Supplier not found.");
          }
        }

        const updatedBiz = await tx.business.update({
          where: { id: businessId },
          data: { nextPurchaseNumber: { increment: 1 } },
          select: { nextPurchaseNumber: true },
        });
        const seq = updatedBiz.nextPurchaseNumber - 1;
        const purchaseNumber = `PUR-${String(seq).padStart(4, "0")}`;

        const paymentStatus: "PAID" | "PARTIAL" | "DUE" = creditTotal.isZero()
          ? "PAID"
          : immediatePaid.gt(ZERO)
            ? "PARTIAL"
            : "DUE";

        const purchase = await tx.purchase.create({
          data: {
            businessId,
            purchaseNumber,
            clientRequestId: input.clientRequestId,
            supplierId: input.supplierId ?? null,
            supplierInvoiceNo: input.supplierInvoiceNo ?? null,
            purchaseDate,
            status: "COMPLETED",
            paymentStatus,
            subtotalExTax,
            totalInputGst,
            freightAmount: input.freightAmount,
            grandTotal,
            amountPaid: immediatePaid,
            amountDue: creditTotal,
            note: input.note ?? null,
            createdByUserId: actorId,
            items: {
              create: prepared.map((l) => ({
                storeProductId: l.product.id,
                productNameSnapshot: l.product.name,
                qty: l.item.qty,
                unitCostEntered: l.item.unitCost,
                costIsTaxInclusive: l.item.costIsTaxInclusive,
                gstRatePct: l.item.gstRatePct,
                taxableLineAmount: l.taxableLine,
                gstLineAmount: l.gstLine,
                allocatedFreight: l.allocatedFreight,
                landedUnitCost: l.landedUnitCost,
                lineTotal: l.lineTotal,
                expiryDate: l.item.expiryDate ?? null,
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
          include: purchaseInclude,
        });

        // Update StoreProduct moving weighted-average cost & qty, append StockMovement.
        for (const l of prepared) {
          const fresh = await tx.storeProduct.findUniqueOrThrow({
            where: { id: l.product.id },
            select: {
              currentQty: true,
              avgUnitCost: true,
              lastPurchasePrice: true,
            },
          });
          const nextAvg = computeWeightedAvgCost(
            fresh.currentQty,
            fresh.avgUnitCost ?? fresh.lastPurchasePrice,
            l.item.qty,
            l.landedUnitCost,
          );
          await tx.storeProduct.update({
            where: { id: l.product.id },
            data: {
              currentQty: { increment: l.item.qty },
              avgUnitCost: nextAvg,
              lastPurchasePrice: l.item.unitCost.toDecimalPlaces(2, HALF_UP),
              purchasePriceIsTaxInclusive: l.item.costIsTaxInclusive,
              isActive: true,
            },
          });
          await tx.stockMovement.create({
            data: {
              businessId,
              storeProductId: l.product.id,
              purchaseId: purchase.id,
              deltaQty: l.item.qty,
              unitCost: l.item.unitCost.toDecimalPlaces(2, HALF_UP),
              costIsTaxInclusive: l.item.costIsTaxInclusive,
              reason: "STOCK_IN",
              note: purchaseNumber,
              expiryDate: l.item.expiryDate ?? null,
              createdByUserId: actorId,
            },
          });
        }

        if (creditTotal.gt(ZERO) && input.supplierId) {
          await tx.supplierLedgerEntry.create({
            data: {
              businessId,
              supplierId: input.supplierId,
              purchaseId: purchase.id,
              entryType: "CREDIT_PURCHASE",
              amount: creditTotal,
              note: purchaseNumber,
              createdByUserId: actorId,
            },
          });
          await tx.supplier.update({
            where: { id: input.supplierId },
            data: { currentPayable: { increment: creditTotal } },
          });
        }

        // Balanced Double-Entry Journal: Purchases post to Inventory ASSET (NEVER Expense/COGS!).
        const inventoryDebit = biz.isGstRegistered
          ? subtotalExTax.plus(input.freightAmount)
          : grandTotal;
        const jLines: JournalLineInput[] = [
          { accountCode: "1200", debit: inventoryDebit, memo: purchaseNumber },
        ];
        if (biz.isGstRegistered && totalInputGst.gt(ZERO)) {
          jLines.push({
            accountCode: "1300",
            debit: totalInputGst,
            memo: purchaseNumber,
          });
        }
        const creditSums = new Map<string, Prisma.Decimal>();
        for (const p of input.payments) {
          const code = mapPaymentMethodToAccountCode(p.method);
          creditSums.set(code, (creditSums.get(code) ?? ZERO).plus(p.amount));
        }
        for (const [code, amt] of creditSums.entries()) {
          jLines.push({ accountCode: code, credit: amt, memo: purchaseNumber });
        }

        await postJournalEntry(tx, {
          businessId,
          entryDate: purchaseDate,
          sourceType: "PURCHASE",
          sourceId: purchase.id,
          description: `Purchase ${purchaseNumber}`,
          createdByUserId: actorId,
          lines: jLines,
        });

        await tx.auditLog.create({
          data: {
            businessId,
            actorId,
            targetId: purchase.id,
            action: "purchase.created",
          },
        });

        return { purchase, idempotent: false };
      });

      send(
        res,
        formatPurchaseDetail(outcome.purchase, outcome.idempotent),
        outcome.idempotent ? 200 : 201,
      );
    } catch (err) {
      if (err instanceof PurchaseError) {
        return fail(res, err.status, err.code, err.message);
      }
      throw err;
    }
  });
}
