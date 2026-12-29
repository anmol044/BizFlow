import { Router } from "express";
import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { heldInput, Refused, amounts } from "./billing.js";
import { send } from "./http.js";

const saved = heldInput.omit({ requestId: true, revision: true });
export function parked(db: PrismaClient) {
  const router = Router();
  router.get("/", async (_req, res) => {
    const rows = await db.heldBill.findMany({
      where: { ...res.locals.scope, closedAt: null },
      orderBy: { updatedAt: "desc" },
    });
    send(
      res,
      rows.map(({ id, revision, draft, updatedAt }) => {
        const data = saved.parse(draft);
        return {
          id,
          revision,
          updatedAt,
          customer: data.customer,
          count: data.lines.length,
        };
      }),
    );
  });
  router.post("/", async (req, res) => {
    const { requestId: id, revision, ...draft } = heldInput.parse(req.body);
    const { businessId, actorId } = res.locals.scope;
    const scope = { businessId, actorId };
    for (const row of draft.lines)
      amounts(row.price, row.quantity, row.discount, row.taxRate);
    const result = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Business" WHERE id=${businessId}::uuid FOR UPDATE`;
      if (await tx.sale.findFirst({ where: { businessId, requestId: id } }))
        throw new Refused("ALREADY_ISSUED");
      if (draft.customerId)
        draft.customer = (
          await tx.customer.findFirstOrThrow({
            where: { businessId, id: draft.customerId, archivedAt: null },
          })
        ).name;
      const products = await tx.product.findMany({
        where: {
          businessId,
          archivedAt: null,
          id: { in: draft.lines.map((l) => l.productId) },
        },
        select: { id: true, kind: true },
      });
      if (products.length !== draft.lines.length)
        throw new Refused("PRODUCT_UNAVAILABLE");
      if (
        products.some(
          (p) =>
            p.kind === "PACKAGED" &&
            !new Prisma.Decimal(
              draft.lines.find((l) => l.productId === p.id)!.quantity,
            ).isInteger(),
        )
      )
        throw new Refused("WHOLE_PACKS_REQUIRED");
      const select = { id: true, revision: true };
      const bill = revision
        ? await tx.heldBill.update({
            where: { id, ...scope, closedAt: null, revision },
            data: { draft, revision: { increment: 1 } },
            select,
          })
        : await tx.heldBill.create({ data: { id, ...scope, draft }, select });
      await tx.auditLog.create({
        data: { ...scope, action: "invoice.parked", targetId: id },
      });
      return bill;
    });
    send(res, result, 201);
  });
  router.get("/:id", async (req, res) => {
    const { businessId, actorId } = res.locals.scope;
    const bill = await db.heldBill.findFirstOrThrow({
      where: {
        id: z.uuid().parse(req.params.id),
        businessId,
        actorId,
        closedAt: null,
      },
    });
    const draft = saved.parse(bill.draft);
    const products = await db.product.findMany({
      where: {
        businessId,
        archivedAt: null,
        id: { in: draft.lines.map((l) => l.productId) },
      },
      select: {
        id: true,
        sku: true,
        name: true,
        kind: true,
        unit: true,
        packLabel: true,
        sellingPrice: true,
        stock: true,
      },
    });
    if (products.length !== draft.lines.length)
      throw new Refused("PRODUCT_UNAVAILABLE");
    send(res, {
      ...draft,
      requestId: bill.id,
      revision: bill.revision,
      lines: draft.lines.map(({ productId, price, ...line }) => {
        const product = products.find((p) => p.id === productId)!;
        return {
          ...line,
          product,
          priceChanged: !product.sellingPrice.eq(price),
        };
      }),
    });
  });
  router.delete("/:id", async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const { revision } = z
      .strictObject({ revision: z.number().int().positive() })
      .parse(req.body);
    const { businessId, actorId } = res.locals.scope;
    await db.$transaction(async (tx) => {
      await tx.heldBill.update({
        where: { id, businessId, actorId, revision, closedAt: null },
        data: { closedAt: new Date(), draft: {} },
      });
      await tx.auditLog.create({
        data: {
          businessId,
          actorId,
          targetId: id,
          action: "invoice.park_discarded",
        },
      });
    });
    send(res, null);
  });
  return router;
}
