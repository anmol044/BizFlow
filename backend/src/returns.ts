import { createHash, randomUUID } from "node:crypto";
import { Router } from "express";
import type { PrismaClient, Prisma } from "@prisma/client";
import { z } from "zod";
import { checkout, settle, Refused, amounts } from "./billing.js";
import { send, fail } from "./http.js";
import { D, returnedAmounts } from "./metrics.js";
const qty = z.string().regex(/^\d{1,12}(\.\d{1,3})?$/);
const reason = z.string().trim().min(1).max(200);
const productId = z.uuid().toLowerCase();
const draft = z.strictObject({
  reason,
  method: z.enum(["CASH", "UPI", "CARD"]),
  items: z
    .array(z.strictObject({ productId, good: qty, damaged: qty }))
    .min(1)
    .max(50),
  replacements: z
    .array(
      z.strictObject({
        productId,
        quantity: qty,
        discount: z
          .string()
          .regex(/^\d{1,28}(\.\d{1,2})?$/)
          .default("0"),
        taxRate: z
          .string()
          .regex(/^\d{1,3}(\.\d{1,2})?$/)
          .refine((v) => new D(v).lte(100))
          .default("0"),
        price: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/),
      }),
    )
    .max(50),
});
const posting = draft.extend({
  requestId: z.uuid(),
  quote: z.string().length(64),
});
type Tx = Prisma.TransactionClient;
type Scope = { businessId: string; actorId: string };
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
async function lock(tx: Tx, businessId: string, id: string) {
  await tx.$queryRaw`SELECT id FROM "Sale" WHERE "businessId"=${businessId}::uuid AND id=${id}::uuid FOR UPDATE`;
}
async function processReturn(
  tx: Tx,
  scope: Scope,
  id: string,
  input: z.infer<typeof draft> | z.infer<typeof posting>,
) {
  const { businessId, actorId } = scope;
  const post = "requestId" in input;
  const fingerprint = hash(input);
  if (post) {
    await tx.$queryRaw`SELECT id FROM "Business" WHERE id=${businessId}::uuid FOR UPDATE`;
    const prior = await tx.creditNote.findFirst({
      where: { businessId, requestId: input.requestId },
    });
    if (prior) {
      if (
        prior.saleId !== id ||
        prior.actorId !== actorId ||
        prior.fingerprint !== fingerprint
      )
        throw new Refused("REQUEST_ID_REUSED");
      return prior;
    }
  }
  await lock(tx, businessId, id);
  const s = await tx.sale.findFirstOrThrow({
    where: { businessId, id },
    include: {
      items: { include: { product: true } },
      payments: true,
      notes: true,
      cancellations: { where: { status: "PENDING" } },
    },
  });
  if (s.cancelledAt || s.cancellations.length)
    throw new Refused("CANCELLED_OR_PENDING");
  for (const group of [input.items, input.replacements])
    if (new Set(group.map((x) => x.productId)).size !== group.length)
      throw new Refused("DUPLICATE_PRODUCT");
  let value = new D(0);
  const number = "CN-" + s.number + "-" + (s.notes.length + 1);
  const lines = [];
  for (const row of input.items) {
    const item = s.items.find((i) => i.productId === row.productId);
    if (!item) throw new Refused("UNKNOWN_LINE");
    const before = new D(item.returned.toString()),
      after = before.plus(row.good).plus(row.damaged);
    if (
      after.lte(before) ||
      after.gt(item.quantity.toString()) ||
      ((item.packaged ?? item.product.kind === "PACKAGED") &&
        (!new D(row.good).isInteger() || !new D(row.damaged).isInteger()))
    )
      throw new Refused("CHECK_RETURN_QUANTITY");
    const start = returnedAmounts(item, before),
      end = returnedAmounts(item, after);
    const tax = end.tax.minus(start.tax),
      amount = end.amount.minus(start.amount);
    value = value.plus(amount);
    lines.push({
      ...row,
      name: item.name,
      sku: item.sku,
      unit: item.unit,
      amount: amount.toFixed(2),
      tax: tax.toFixed(2),
      discount: end.discount.minus(start.discount).toFixed(2),
    });
    if (post) {
      await tx.saleItem.update({
        where: { businessId, id: item.id },
        data: {
          returned: after.toFixed(3),
          damaged: { increment: row.damaged },
        },
      });
      if (new D(row.good).gt(0)) {
        const [p] = await tx.product.updateManyAndReturn({
          where: {
            id: item.productId,
            businessId,
            archivedAt: null,
            stock: {
              lte: new D("999999999999.999").minus(row.good).toFixed(3),
            },
          },
          data: { stock: { increment: row.good } },
        });
        if (!p) throw new Refused("CHECK_RETURN_STOCK");
        await tx.stockMovement.create({
          data: {
            ...scope,
            productId: p.id,
            delta: row.good,
            balance: p.stock,
            reason: "Return " + number,
          },
        });
      }
    }
  }
  const reduced = D.min(value, new D(s.total.toString()).minus(s.paid));
  const credit = s.payments
    .filter((p) => p.method === "STORE_CREDIT")
    .reduce((n, p) => n.plus(p.amount), new D(0))
    .minus(s.notes.reduce((n, c) => n.plus(c.restored), new D(0)));
  const restored = D.min(value.minus(reduced), credit);
  const available = value.minus(reduced).minus(restored);
  let replacement = new D(0);
  for (const row of input.replacements) {
    const p = await tx.product.findFirstOrThrow({
      where: { businessId, id: row.productId, archivedAt: null },
    });
    if (
      !p.sellingPrice.eq(row.price) ||
      !new D(row.quantity).gt(0) ||
      p.stock.lt(row.quantity) ||
      (p.kind === "PACKAGED" && !new D(row.quantity).isInteger())
    )
      throw new Refused("CHECK_PRICE_AND_STOCK");
    replacement = replacement.plus(
      amounts(row.price, row.quantity, row.discount, row.taxRate).amount,
    );
  }
  const applied = D.min(available, replacement);
  const result = {
    number,
    amount: value.toFixed(2),
    reduced: reduced.toFixed(2),
    restored: restored.toFixed(2),
    applied: applied.toFixed(2),
    refund: available.minus(applied).toFixed(2),
    collected: replacement.minus(applied).toFixed(2),
    lines,
  };
  const quote = hash([
    id,
    result,
    input.reason,
    input.method,
    input.replacements,
    s.total,
    s.paid,
  ]);
  if (!post) return { ...result, quote };
  if (quote !== input.quote) throw new Refused("REVIEW_CHANGED_TOTALS");
  let replacementId: string | undefined;
  if (input.replacements.length)
    replacementId = await checkout(
      tx,
      scope,
      {
        requestId: randomUUID(),
        customer: s.customer,
        customerId: s.customerId ?? undefined,
        lines: input.replacements,
        method: new D(result.collected).gt(0) ? input.method : "CREDIT",
        paid: result.collected,
      },
      result.applied,
    );
  if (restored.gt(0)) {
    if (!s.customerId) throw new Refused("CUSTOMER_PROFILE_REQUIRED");
    await tx.customerCollection.create({
      data: {
        ...scope,
        customerId: s.customerId,
        requestId: randomUUID(),
        amount: result.restored,
        creditDelta: result.restored,
        method: "RESTORE",
        allocations: [{ saleId: id, number, amount: result.restored }],
      },
    });
  }
  await tx.sale.update({
    where: { businessId, id },
    data: {
      originalTotal: s.originalTotal ?? s.total,
      total: { decrement: result.amount },
      paid: { decrement: value.minus(reduced).toFixed(2) },
    },
  });
  const note = await tx.creditNote.create({
    data: {
      ...scope,
      ...result,
      saleId: id,
      requestId: input.requestId,
      fingerprint,
      reason: input.reason,
      method: input.method,
      replacementId,
    },
  });
  await tx.auditLog.create({
    data: {
      ...scope,
      action: replacementId ? "sale.exchanged" : "sale.returned",
      targetId: note.id,
    },
  });
  return note;
}
export function returnsRouter(db: PrismaClient) {
  const router = Router();
  router.post("/:id/cancellations", async (req, res) => {
    const { businessId, actorId } = res.locals.scope,
      saleId = z.uuid().parse(req.params.id);
    const input = z.strictObject({ reason }).parse(req.body);
    const request = await db.$transaction(async (tx) => {
      await lock(tx, businessId, saleId);
      const s = await tx.sale.findFirstOrThrow({
        where: { businessId, id: saleId },
      });
      if (
        s.cancelledAt ||
        s.originalTotal ||
        (await tx.creditNote.findFirst({
          where: { businessId, replacementId: saleId },
        }))
      )
        throw new Refused("USE_RETURN_OR_CHECK_INVOICE");
      const row = await tx.cancellation.create({
        data: { businessId, actorId, saleId, ...input },
      });
      await tx.auditLog.create({
        data: {
          businessId,
          actorId,
          action: "cancellation.requested",
          targetId: row.id,
        },
      });
      return row;
    });
    send(res, request, 201);
  });
  router.post("/:id/cancellations/:request", async (req, res) => {
    if (!["OWNER", "MANAGER"].includes(res.locals.member.role))
      return fail(res, 403, "FORBIDDEN");
    const { businessId, actorId } = res.locals.scope,
      saleId = z.uuid().parse(req.params.id),
      id = z.uuid().parse(req.params.request);
    const { status } = z
      .strictObject({ status: z.enum(["APPROVED", "REJECTED"]) })
      .parse(req.body);
    await db.$transaction(
      async (tx) => {
        await lock(tx, businessId, saleId);
        const [r] = await tx.cancellation.updateManyAndReturn({
          where: {
            id,
            businessId,
            saleId,
            status: "PENDING",
            actorId: { not: actorId },
          },
          data: { status, reviewerId: actorId, decidedAt: new Date() },
        });
        if (!r) throw new Refused("CHECK_REQUEST_AND_REVIEWER");
        if (status === "APPROVED")
          await settle(tx, res.locals.scope, saleId, { reason: r.reason });
        await tx.auditLog.create({
          data: {
            businessId,
            actorId,
            action: "cancellation." + status.toLowerCase(),
            targetId: id,
          },
        });
      },
      { timeout: 15000 },
    );
    send(res, null);
  });
  router.post(["/:id/returns", "/:id/returns/preview"], async (req, res) => {
    if (!["OWNER", "MANAGER"].includes(res.locals.member.role))
      return fail(res, 403, "FORBIDDEN");
    const id = z.uuid().parse(req.params.id);
    const input = /\/preview\/?$/i.test(req.path)
      ? draft.parse(req.body)
      : posting.parse(req.body);
    send(
      res,
      await db.$transaction(
        (tx) => processReturn(tx, res.locals.scope, id, input),
        { timeout: 15000 },
      ),
    );
  });
  return router;
}
