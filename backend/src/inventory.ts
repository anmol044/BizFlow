import { Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { send } from "./http.js";
import { z } from "zod";
import { stock } from "./stock.js";
export function inventory(db: PrismaClient) {
  const router = Router();
  router.use((_req, res, next) => {
    res.locals.canManage = ["OWNER", "MANAGER"].includes(
      res.locals.member.role,
    );
    next();
  });
  router.get("/categories", async (_req, res) => {
    const businessId = res.locals.member.businessId;
    send(
      res,
      await db.category.findMany({
        where: { businessId },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
    );
  });
  router.get("/products", async (req, res) => {
    const { q, page, categoryId, status, barcode } = z
      .strictObject({
        barcode: z.string().trim().min(1).max(100).optional(),
        status: z.enum(["active", "low", "out", "archived"]).default("active"),
        q: z.string().trim().max(100).default(""),
        categoryId: z.uuid().optional(),
        page: z.coerce.number().int().min(1).max(100000).default(1),
      })
      .parse(req.query);
    const search = {
      contains: q.replace(/[\\%_]/g, "\\$&"),
      mode: "insensitive" as const,
    };
    const manageable = Boolean(res.locals.canManage);
    const active = {
      businessId: res.locals.member.businessId,
      archivedAt: null,
    };
    const low = { gt: 0, lte: db.product.fields.minimum };
    const where = {
      businessId: res.locals.member.businessId,
      categoryId,
      barcode,
      archivedAt: status === "archived" ? { not: null } : null,
      stock: status === "low" ? low : status === "out" ? 0 : undefined,
      OR: q
        ? [{ name: search }, { sku: search }, { barcode: search }]
        : undefined,
    };
    const [total, items, lowCount, outCount] = await db.$transaction([
      db.product.count({ where }),
      db.product.findMany({
        where,
        select: {
          id: true,
          name: true,
          unit: true,
          stock: true,
          minimum: true,
          purchasePrice: manageable,
          sellingPrice: true,
          sku: true,
          barcode: true,
          kind: true,
          packLabel: true,
          mrp: true,
          gstRate: true,
          gstInclusive: true,
          category: { select: { id: true, name: true } },
        },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        skip: (page - 1) * 25,
        take: 25,
      }),
      db.product.count({ where: { ...active, stock: low } }),
      db.product.count({ where: { ...active, stock: 0 } }),
    ]);
    send(res, { total, items, lowCount, outCount, manageable });
  });
  router.use(stock(db));
  return router;
}
