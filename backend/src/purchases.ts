import { randomUUID } from "node:crypto";
import { sum, split, money } from "./accounts.js";
import { Router } from "express";
import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { send, fail } from "./http.js";
const D = Prisma.Decimal.clone({
  precision: 40,
  rounding: Prisma.Decimal.ROUND_HALF_UP,
});
const code = z.string().trim().min(1).max(80).toUpperCase();
const line = z.strictObject({
  productId: z.uuid().toLowerCase(),
  unitCost: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/),
  quantity: z
    .string()
    .regex(/^\d{1,12}(\.\d{1,3})?$/)
    .refine((v) => new D(v).gt(0)),
});
class ReceiptError extends Error {}
const receiptSchema = z
  .strictObject({
    invoice: code,
    invoiceDate: z.iso.date(),
    dueDate: z.iso.date().optional(),
    freight: money.default("0"),
    payment: split.prefault({}),
  })
  .refine((x) => !x.dueDate || x.dueDate >= x.invoiceDate);
// Product ID order breaks ties for leftover paise.
export function allocateFreight(values: string[], freight: string) {
  const cents = (v: string) => BigInt(new D(v).toFixed(2).replace(".", ""));
  const weights = values.map(cents),
    total = weights.reduce((a, b) => a + b, 0n),
    cost = cents(freight);
  if (!cost) return values.map(() => "0.00");
  if (!total) throw new ReceiptError("FREIGHT_REQUIRES_VALUE");
  const shares = weights.map((w) => (w * cost) / total);
  const remaining = Number(cost - shares.reduce((a, b) => a + b, 0n));
  const rank = weights
    .map((w, i) => ({ i, r: (w * cost) % total }))
    .sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  for (const { i } of rank.slice(0, remaining)) shares[i] = shares[i]! + 1n;
  return shares.map((x) => new D(x.toString()).div(100).toFixed(2));
}
async function receive(
  tx: Prisma.TransactionClient,
  scope: { businessId: string; actorId: string },
  id: string,
  {
    invoice,
    invoiceDate,
    freight,
    dueDate,
    payment,
  }: z.infer<typeof receiptSchema>,
) {
  const { businessId } = scope;
  const [order] = await tx.purchase.updateManyAndReturn({
    where: { id, businessId, receivedAt: null },
    data: {
      invoice,
      invoiceDate: new Date(invoiceDate),
      receivedAt: new Date(),
    },
  });
  if (!order) return false;
  const rows = await tx.purchaseItem.findMany({
    where: { businessId, purchaseId: id },
    orderBy: { productId: "asc" },
  });

  const payableTotal = new D(order.total.toString()).plus(freight);
  if (sum(payment).gt(payableTotal)) throw new ReceiptError("OVERPAYMENT");
  const shares = allocateFreight(
    rows.map((r) => r.amount.toFixed(2)),
    freight,
  );
  await tx.purchase.update({
    where: { businessId, id },
    data: {
      freight,
      payableTotal: payableTotal.toFixed(2),
      dueDate: dueDate ? new Date(dueDate) : null,
    },
  });
  if (sum(payment).gt(0))
    await tx.supplierPayment.create({
      data: { ...scope, ...payment, purchaseId: id, requestId: randomUUID() },
    });
  for (const [index, row] of rows.entries()) {
    const freightShare = shares[index]!;
    const landedCost = new D(row.unitCost.toString())
      .plus(new D(freightShare).div(row.quantity.toString()))
      .toFixed(2);
    if (new D(landedCost).gte("1000000000000"))
      throw new ReceiptError("COST_LIMIT");
    await tx.purchaseItem.update({
      where: { id: row.id, businessId },
      data: { freightShare, landedCost },
    });

    const [p] = await tx.product.updateManyAndReturn({
      where: {
        id: row.productId,
        businessId,
        archivedAt: null,
        stock: {
          lte: new D("999999999999.999")
            .minus(row.quantity.toFixed(3))
            .toFixed(3),
        },
      },
      data: {
        stock: { increment: row.quantity },
        purchasePrice: landedCost,
      },
    });
    if (!p) throw new ReceiptError("CHECK_ARCHIVED_PRODUCTS_OR_STOCK_CAPACITY");
    await tx.stockMovement.create({
      data: {
        ...scope,
        productId: p.id,
        reason: "Received " + order.reference,
        delta: row.quantity,
        balance: p.stock,
        createdAt: new Date(),
      },
    });
  }
  await tx.auditLog.create({
    data: {
      ...scope,
      action: "purchase.received",
      targetId: id,
    },
  });

  return true;
}
export function purchases(db: PrismaClient) {
  const router = Router();
  router.get("/", async (req, res) => {
    const { businessId } = res.locals.scope;
    const { supplierId, page, q } = z
      .strictObject({
        supplierId: z.uuid().optional(),
        q: z.string().trim().max(80).default(""),
        page: z.coerce.number().int().positive().max(100000).default(1),
      })
      .parse(req.query);
    const search = {
      contains: q.replace(/[\\%_]/g, "\\$&"),
      mode: "insensitive" as const,
    };
    const where = {
      businessId,
      supplierId,
      OR: q ? [{ invoice: search }, { reference: search }] : undefined,
    };
    const [count, orders] = await db.$transaction([
      db.purchase.count({ where }),
      db.purchase.findMany({
        where,
        include: {
          supplier: { select: { name: true } },
          items: {
            include: {
              product: { select: { name: true, sku: true, unit: true } },
            },
          },
        },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: (page - 1) * 20,
        take: 20,
      }),
    ]);
    send(res, {
      count,
      orders: orders.map((o) => ({
        ...o,
        total: o.total.toFixed(2),
        payableTotal: o.payableTotal?.toFixed(2) ?? null,
        freight: o.freight.toFixed(2),
        items: o.items.map((i) => ({
          ...i,
          freightShare: i.freightShare?.toFixed(2) ?? null,
          landedCost: i.landedCost?.toFixed(2) ?? null,
          amount: i.amount.toFixed(2),
        })),
      })),
    });
  });
  router.post("/", async (req, res) => {
    const { businessId } = res.locals.scope;
    const { supplierId, reference, items, receipt } = z
      .strictObject({
        supplierId: z.uuid(),
        reference: code,
        receipt: receiptSchema.optional(),
        items: z
          .array(line)
          .min(1)
          .max(50)
          .refine(
            (rows) =>
              new Set(rows.map((x) => x.productId)).size === rows.length,
          ),
      })
      .parse(req.body);
    const order = await db.$transaction(
      async (tx) => {
        await tx.supplier.findFirstOrThrow({
          where: { id: supplierId, businessId, archivedAt: null },
        });
        const products = await tx.product.findMany({
          select: { id: true, kind: true },
          where: {
            businessId,
            archivedAt: null,
            id: { in: items.map((i) => i.productId) },
          },
        });
        if (products.length !== items.length) return null;
        const packs = new Set(
          products.filter((p) => p.kind === "PACKAGED").map((p) => p.id),
        );
        if (
          items.some(
            (i) => packs.has(i.productId) && !new D(i.quantity).isInteger(),
          )
        )
          return "WHOLE_PACKS_REQUIRED" as const;
        const rows = items.map((i) => ({
          ...i,
          businessId,
          amount: new D(i.quantity).times(i.unitCost).toFixed(2),
        }));
        const total = rows
          .reduce((n, row) => n.plus(row.amount), new D(0))
          .toFixed(2);
        const purchase = await tx.purchase.create({
          data: { supplierId, reference, businessId, total },
        });
        await tx.purchaseItem.createMany({
          data: rows.map((row) => ({ ...row, purchaseId: purchase.id })),
        });
        await tx.auditLog.create({
          data: {
            ...res.locals.scope,
            action: "purchase.ordered",
            targetId: purchase.id,
          },
        });
        if (receipt) await receive(tx, res.locals.scope, purchase.id, receipt);
        return { id: purchase.id, total };
      },
      { timeout: 15000 },
    );
    if (order === "WHOLE_PACKS_REQUIRED") return fail(res, 400, order);
    if (!order) return fail(res, 404, "PRODUCT_UNAVAILABLE");
    send(res, order, 201);
  });
  router.post("/:id/receive", async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const input = receiptSchema.parse(req.body);
    const received = await db.$transaction(
      (tx) => receive(tx, res.locals.scope, id, input),
      { timeout: 15000 },
    );
    if (!received) return fail(res, 409, "ORDER_UNAVAILABLE_OR_RECEIVED");
    send(res, null);
  });
  router.use(
    (
      error: unknown,
      _req: import("express").Request,
      res: import("express").Response,
      next: import("express").NextFunction,
    ) => {
      if (error instanceof ReceiptError) return fail(res, 409, error.message);
      next(error);
    },
  );
  return router;
}
