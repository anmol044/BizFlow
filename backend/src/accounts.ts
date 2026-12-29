import { randomUUID } from "node:crypto";
import { Router } from "express";
import {
  Prisma,
  type PrismaClient,
  type SupplierPayment,
} from "@prisma/client";
import { z } from "zod";
import { fail, send } from "./http.js";
const D = Prisma.Decimal.clone({ precision: 60 });
export const money = z.string().regex(/^\d{1,26}(\.\d{1,2})?$/);
const collection = z.strictObject({
  requestId: z.uuid(),
  method: z.enum(["CASH", "UPI", "CARD", "STORE_CREDIT"]),
  amount: money.refine((x) => new D(x).gt(0)),
});
export const split = z.strictObject({
  cash: money.default("0"),
  upi: money.default("0"),
  card: money.default("0"),
});
export function sum(p: z.infer<typeof split> | SupplierPayment) {
  return new D(p.cash.toString())
    .plus(p.upi.toString())
    .plus(p.card.toString());
}
const paid = (rows: SupplierPayment[]) =>
  rows.reduce((n, p) => n.plus(sum(p)), new D(0));
export function accounts(db: PrismaClient) {
  const router = Router();
  router.post("/customers/:id/collections", async (req, res) => {
    const { businessId, actorId } = res.locals.scope,
      customerId = z.uuid().toLowerCase().parse(req.params.id);
    const input = collection.parse(req.body),
      amount = new D(input.amount),
      apply = input.method === "STORE_CREDIT";
    const result = await db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Customer" WHERE id=${customerId}::uuid AND "businessId"=${businessId}::uuid FOR UPDATE`;
        await tx.customer.findFirstOrThrow({
          where: { businessId, id: customerId, archivedAt: null },
        });
        const prior = await tx.customerCollection.findFirst({
          where: { businessId, requestId: input.requestId },
        });
        if (prior)
          return prior.customerId === customerId &&
            prior.actorId === actorId &&
            prior.amount.eq(input.amount) &&
            prior.method === input.method
            ? prior
            : "REQUEST_ID_REUSED";
        if (apply) {
          const credit = await tx.customerCollection.aggregate({
            where: { businessId, customerId },
            _sum: { creditDelta: true },
          });
          if (amount.gt(credit._sum.creditDelta?.toString() ?? "0"))
            return "INSUFFICIENT_STORE_CREDIT";
        }
        const rows = await tx.$queryRaw<
          { id: string; number: string; due: Prisma.Decimal }[]
        >`SELECT id,number,total-paid AS due FROM "Sale" WHERE "businessId"=${businessId}::uuid AND "customerId"=${customerId}::uuid AND "cancelledAt" IS NULL AND total>paid ORDER BY "createdAt",id FOR UPDATE`;
        let left = amount;
        const allocations = [];
        for (const row of rows) {
          if (left.isZero()) break;
          const part = D.min(left, row.due.toString());
          allocations.push({
            saleId: row.id,
            number: row.number,
            amount: part.toFixed(2),
          });
          left = left.minus(part);
        }
        if (apply && left.gt(0)) return "EXCEEDS_OUTSTANDING";
        const batch = await tx.customerCollection.create({
          data: {
            businessId,
            actorId,
            customerId,
            ...input,
            allocations,
            creditDelta: (apply ? amount.negated() : left).toFixed(2),
          },
        });
        for (const { saleId, amount } of allocations) {
          await tx.sale.update({
            where: { businessId, id: saleId },
            data: { paid: { increment: amount } },
          });
          await tx.payment.create({
            data: {
              businessId,
              actorId,
              saleId,
              amount,
              method: input.method,
              requestId: randomUUID(),
            },
          });
        }
        await tx.auditLog.create({
          data: {
            businessId,
            actorId,
            action: apply ? "credit.applied" : "customer.collected",
            targetId: batch.id,
          },
        });
        return batch;
      },
      { timeout: 15000 },
    );
    if (typeof result === "string") return fail(res, 409, result);
    send(res, result);
  });
  router.get("/suppliers/:id/ledger", async (req, res) => {
    const { businessId } = res.locals.scope,
      supplierId = z.uuid().parse(req.params.id);
    await db.supplier.findFirstOrThrow({
      where: { businessId, id: supplierId },
    });
    const invoices = await db.purchase.findMany({
      where: { businessId, supplierId, receivedAt: { not: null } },
      include: { payments: { orderBy: { createdAt: "desc" } } },
      orderBy: { receivedAt: "desc" },
    });
    let balance = new D(0);
    const rows = invoices.map((o) => {
      const settled = paid(o.payments);
      const due = o.payableTotal
        ? new D(o.payableTotal.toString()).minus(settled)
        : null;
      if (due) balance = balance.plus(due);
      return {
        ...o,
        payableTotal: o.payableTotal?.toFixed(2) ?? null,
        payments: o.payments.map((p) => ({
          ...p,
          cash: p.cash.toFixed(2),
          upi: p.upi.toFixed(2),
          card: p.card.toFixed(2),
        })),
        paid: due ? settled.toFixed(2) : null,
        due: due?.toFixed(2) ?? null,
      };
    });
    send(res, { balance: balance.toFixed(2), rows });
  });
  router.post("/purchases/:id/payments", async (req, res) => {
    const { businessId, actorId } = res.locals.scope,
      purchaseId = z.uuid().toLowerCase().parse(req.params.id);
    const input = split
      .extend({ requestId: z.uuid() })
      .refine((p) => sum(p).gt(0))
      .parse(req.body);
    const result = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Purchase" WHERE id=${purchaseId}::uuid AND "businessId"=${businessId}::uuid FOR UPDATE`;
      const o = await tx.purchase.findFirstOrThrow({
        where: { id: purchaseId, businessId },
        include: { payments: true },
      });
      if (!o.payableTotal) return "NO_VERIFIED_PAYABLE";
      const prior = await tx.supplierPayment.findFirst({
        where: { businessId, requestId: input.requestId },
      });
      if (prior)
        return prior.purchaseId === purchaseId &&
          prior.actorId === actorId &&
          prior.cash.eq(input.cash) &&
          prior.upi.eq(input.upi) &&
          prior.card.eq(input.card)
          ? prior
          : "REQUEST_ID_REUSED";
      if (paid(o.payments).plus(sum(input)).gt(o.payableTotal.toString()))
        return "OVERPAYMENT";
      const p = await tx.supplierPayment.create({
        data: { businessId, actorId, purchaseId, ...input },
      });
      await tx.auditLog.create({
        data: { businessId, actorId, action: "supplier.paid", targetId: p.id },
      });
      return p;
    });
    if (typeof result === "string") return fail(res, 409, result);
    send(res, result);
  });
  return router;
}
