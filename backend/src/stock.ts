import { Router } from "express";
import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { send, fail } from "./http.js";
const label = z.string().trim().min(1).max(100);
const money = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/);
const quantity = z.string().regex(/^\d{1,12}(\.\d{1,3})?$/);
const fields = z.strictObject({
  mrp: z
    .union([money, z.literal(""), z.null()])
    .transform((v) => v || null)
    .optional(),
  gstRate: z
    .union([
      z.string().regex(/^(100([.]0{1,2})?|[0-9]{1,2}([.][0-9]{1,2})?)$/),
      z.literal(""),
      z.null(),
    ])
    .transform((v) => v || null)
    .optional(),
  gstInclusive: z
    .union([
      z.boolean(),
      z.enum(["true", "false"]).transform((s) => s === "true"),
    ])
    .optional(),
  name: label,
  sku: label.toUpperCase(),
  barcode: z
    .string()
    .trim()
    .max(100)
    .transform((v) => v || null),
  purchasePrice: money,
  sellingPrice: money,
  minimum: quantity,
  category: label,
});
const whole = (v: string) => new Prisma.Decimal(v).isInteger();
const create = fields
  .extend({
    unit: label.max(20),
    stock: quantity,
    kind: z.enum(["STANDARD", "PACKAGED", "LOOSE"]).default("STANDARD"),
    packLabel: z
      .string()
      .trim()
      .max(40)
      .nullish()
      .transform((v) => v || null),
  })
  .refine((v) =>
    v.kind === "PACKAGED"
      ? v.unit === "pack" && !!v.packLabel && whole(v.stock) && whole(v.minimum)
      : !v.packLabel && (v.kind !== "LOOSE" || ["kg", "L"].includes(v.unit)),
  );
const adjustment = z.strictObject({
  reason: label,
  delta: z
    .string()
    .regex(/^-?\d{1,12}(\.\d{1,3})?$/)
    .transform((s) => new Prisma.Decimal(s))
    .refine((n) => !n.isZero()),
});
async function categoryId(
  tx: Prisma.TransactionClient,
  businessId: string,
  name: string,
) {
  const normalized = name.toLowerCase();
  return (
    await tx.category.upsert({
      where: { businessId_normalized: { businessId, normalized } },
      create: { businessId, name, normalized },
      update: {},
    })
  ).id;
}
export function stock(db: PrismaClient) {
  const router = Router();
  router.use((_req, res, next) => {
    if (!res.locals.canManage) return fail(res, 403, "FORBIDDEN");
    next();
  });
  router.get("/products/:id/history", async (req, res) => {
    const businessId = res.locals.member.businessId,
      productId = z.uuid().parse(req.params.id);
    const page = z.coerce
      .number()
      .int()
      .positive()
      .max(100000)
      .default(1)
      .parse(req.query.page);
    await db.product.findFirstOrThrow({ where: { id: productId, businessId } });
    send(
      res,
      await db.stockMovement.findMany({
        where: { businessId, productId },
        include: { actor: { select: { name: true } } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * 25,
        take: 25,
      }),
    );
  });
  router.post("/categories", async (req, res) => {
    const businessId = res.locals.member.businessId;
    const { name } = z.strictObject({ name: label }).parse(req.body);
    send(
      res,
      await db.category.create({
        data: { name, businessId, normalized: name.toLowerCase() },
      }),
      201,
    );
  });
  router.patch("/categories/:id", async (req, res) => {
    const businessId = res.locals.member.businessId,
      id = z.uuid().parse(req.params.id);
    const { name } = z.strictObject({ name: label }).parse(req.body);
    send(
      res,
      await db.category.update({
        where: { id, businessId },
        data: { name, normalized: name.toLowerCase() },
      }),
    );
  });
  router.post(["/products", "/import"], async (req, res) => {
    const rows = z
      .array(create)
      .min(1)
      .max(25)
      .parse(req.path === "/import" ? req.body : [req.body]);
    const businessId = res.locals.member.businessId,
      actorId = res.locals.userId;
    const saved = await db.$transaction(async (tx) => {
      const result = [];
      for (const { category, ...data } of rows) {
        const product = await tx.product.create({
          data: {
            ...data,
            businessId,
            categoryId: await categoryId(tx, businessId, category),
          },
        });
        if (!product.stock.isZero())
          await tx.stockMovement.create({
            data: {
              productId: product.id,
              businessId,
              actorId,
              delta: product.stock,
              balance: product.stock,
              reason: "Opening stock",
            },
          });
        await tx.auditLog.create({
          data: {
            actorId,
            businessId,
            targetId: product.id,
            action: "product.created",
          },
        });
        result.push(product);
      }
      return result;
    });
    send(res, req.path === "/import" ? { count: saved.length } : saved[0], 201);
  });
  router.patch("/products/:id", async (req, res) => {
    const businessId = res.locals.member.businessId,
      id = z.uuid().parse(req.params.id);
    const { category, ...input } = fields.parse(req.body);
    if (
      !whole(input.minimum) &&
      (await db.product.findFirst({
        where: { id, businessId, kind: "PACKAGED" },
      }))
    )
      return fail(res, 400, "WHOLE_PACKS_REQUIRED");
    send(
      res,
      await db.$transaction(async (tx) => {
        const product = await tx.product.update({
          where: { id, businessId, archivedAt: null },
          data: {
            ...input,
            categoryId: await categoryId(tx, businessId, category),
          },
        });
        await tx.auditLog.create({
          data: {
            actorId: res.locals.userId,
            businessId,
            targetId: id,
            action: "product.updated",
          },
        });
        return product;
      }),
    );
  });
  router.post("/products/:id/archive", async (req, res) => {
    const businessId = res.locals.member.businessId,
      id = z.uuid().parse(req.params.id);
    const ok = await db.$transaction(async (tx) => {
      const result = await tx.product.updateMany({
        where: {
          id,
          businessId,
          archivedAt: null,
          stock: 0,
          purchases: { none: { purchase: { receivedAt: null } } },
        },
        data: { archivedAt: new Date() },
      });
      if (!result.count) return false;
      await tx.auditLog.create({
        data: {
          actorId: res.locals.userId,
          businessId,
          targetId: id,
          action: "product.archived",
        },
      });
      return true;
    });
    if (!ok) return fail(res, 409, "CHECK_STOCK_OR_PENDING_PURCHASES");
    send(res, null);
  });
  router.post("/products/:id/adjust", async (req, res) => {
    const businessId = res.locals.member.businessId,
      id = z.uuid().parse(req.params.id);
    const { delta, reason } = adjustment.parse(req.body);
    if (
      !delta.isInteger() &&
      (await db.product.findFirst({
        where: { id, businessId, kind: "PACKAGED" },
      }))
    )
      return fail(res, 400, "WHOLE_PACKS_REQUIRED");
    const movement = await db.$transaction(async (tx) => {
      // PostgreSQL rechecks the balance predicate after concurrent row updates.
      const [product] = await tx.product.updateManyAndReturn({
        where: {
          id,
          businessId,
          archivedAt: null,
          stock: {
            gte: delta.negated(),
            lte: new Prisma.Decimal("999999999999.999").minus(delta),
          },
        },
        data: { stock: { increment: delta } },
      });
      if (!product) return null;
      return tx.stockMovement.create({
        data: {
          businessId,
          productId: id,
          actorId: res.locals.userId,
          delta,
          reason,
          balance: product.stock,
          createdAt: new Date(),
        },
      });
    });
    if (!movement) return fail(res, 409, "CHECK_STOCK_OR_PRODUCT_AVAILABILITY");
    send(res, movement, 201);
  });
  return router;
}
