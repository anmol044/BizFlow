import { Router, type RequestHandler } from "express";
import { Prisma, type PrismaClient, type Role } from "@prisma/client";
import { z } from "zod";
import { fail, send } from "./http.js";
import {
  computeWeightedAvgCost,
  postJournalEntry,
  type JournalLineInput,
} from "./accounting.js";

function toDecimalString(v: string | number): string | null {
  const s = typeof v === "number" ? (Number.isFinite(v) ? String(v) : "") : v.trim();
  return /^-?\d+(\.\d+)?$/.test(s) ? s : null;
}

const decimalSchema = (
  maxDecimals: number,
  opts: { allowNegative?: boolean; min?: number; max?: number; strictPositive?: boolean } = {},
) =>
  z
    .union([z.string(), z.number()])
    .transform((v, ctx) => {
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
      if (!opts.allowNegative && d.isNegative()) {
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
const qtyNonNegative = decimalSchema(3, { min: 0, max: 999999999 });
const deltaSigned = decimalSchema(3, {
  allowNegative: true,
  min: -999999999,
  max: 999999999,
}).refine((d) => !d.isZero(), "Adjustment must be non-zero");
const moneySchema = decimalSchema(2, { min: 0, max: 9999999999 });
const gstSchema = decimalSchema(2, { min: 0, max: 100 });

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => (s === "" ? null : s))
    .nullable()
    .optional();

const optionalDate = z
  .string()
  .trim()
  .transform((s, ctx) => {
    if (s === "") return null;
    const parsed = new Date(s);
    if (Number.isNaN(parsed.getTime())) {
      ctx.addIssue({ code: "custom", message: "Invalid date" });
      return z.NEVER;
    }
    return parsed;
  })
  .nullable()
  .optional();

const baseUnitSchema = z.enum(["pcs", "kg", "L"]);

const fundingSourceSchema = z
  .enum(["OPENING_STOCK", "CASH", "BANK"])
  .default("OPENING_STOCK");

const stockInCatalog = z.strictObject({
  mode: z.literal("CATALOG"),
  catalogVariantId: z.uuid(),
  qty: qtyPositive,
  sellingPrice: moneySchema,
  mrp: moneySchema.nullable().optional(),
  lastPurchasePrice: moneySchema.nullable().optional(),
  purchasePriceIsTaxInclusive: z.boolean().default(false),
  gstRatePct: gstSchema.optional(),
  priceIsTaxInclusive: z.boolean().default(true),
  lowStockThreshold: qtyNonNegative.nullable().optional(),
  trackExpiry: z.boolean().optional(),
  expiryDate: optionalDate,
  note: optionalText(500),
  fundingSource: fundingSourceSchema,
});

const stockInLoose = z.strictObject({
  mode: z.literal("LOOSE"),
  storeProductId: z.uuid().optional(),
  name: z.string().trim().min(1).max(160).optional(),
  brand: optionalText(120),
  category: optionalText(100),
  baseUnit: baseUnitSchema.default("kg"),
  qty: qtyPositive,
  sellingPrice: moneySchema,
  lastPurchasePrice: moneySchema.nullable().optional(),
  purchasePriceIsTaxInclusive: z.boolean().default(false),
  gstRatePct: gstSchema.default(new Prisma.Decimal(0)),
  priceIsTaxInclusive: z.boolean().default(true),
  lowStockThreshold: qtyNonNegative.nullable().optional(),
  trackExpiry: z.boolean().optional(),
  expiryDate: optionalDate,
  note: optionalText(500),
  fundingSource: fundingSourceSchema,
});

const stockInNewPackaged = z.strictObject({
  mode: z.literal("NEW_PACKAGED"),
  brand: z.string().trim().min(1).max(120),
  name: z.string().trim().min(1).max(160),
  packLabel: z.string().trim().min(1).max(60),
  baseUnit: baseUnitSchema.default("pcs"),
  qty: qtyPositive,
  sellingPrice: moneySchema,
  barcode: optionalText(64),
  hsnCode: optionalText(16),
  category: optionalText(100),
  mrp: moneySchema.nullable().optional(),
  lastPurchasePrice: moneySchema.nullable().optional(),
  purchasePriceIsTaxInclusive: z.boolean().default(false),
  gstRatePct: gstSchema.default(new Prisma.Decimal(0)),
  priceIsTaxInclusive: z.boolean().default(true),
  lowStockThreshold: qtyNonNegative.nullable().optional(),
  trackExpiry: z.boolean().default(false),
  expiryDate: optionalDate,
  note: optionalText(500),
  fundingSource: fundingSourceSchema,
});

const stockInBody = z.discriminatedUnion("mode", [
  stockInCatalog,
  stockInLoose,
  stockInNewPackaged,
]);

const productPatchBody = z
  .strictObject({
    brand: optionalText(120),
    name: z.string().trim().min(1).max(160).optional(),
    packLabel: optionalText(60),
    category: optionalText(100),
    barcode: optionalText(64),
    hsnCode: optionalText(16),
    mrp: moneySchema.nullable().optional(),
    sellingPrice: moneySchema.optional(),
    lastPurchasePrice: moneySchema.nullable().optional(),
    purchasePriceIsTaxInclusive: z.boolean().optional(),
    gstRatePct: gstSchema.optional(),
    priceIsTaxInclusive: z.boolean().optional(),
    lowStockThreshold: qtyNonNegative.nullable().optional(),
    trackExpiry: z.boolean().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0);

const adjustBody = z.strictObject({
  reason: z.enum(["ADJUSTMENT", "DAMAGE"]),
  deltaQty: deltaSigned,
  note: z.string().trim().min(1).max(500),
  allowNegative: z.boolean().default(false),
});

const catalogQuery = z.strictObject({
  q: z.string().trim().max(100).optional(),
  barcode: z.string().trim().max(64).optional(),
  looseOnly: z.enum(["true", "false"]).optional(),
});

const productListQuery = z.strictObject({
  q: z.string().trim().max(100).optional(),
  type: z.enum(["PACKAGED", "LOOSE"]).optional(),
  lowStock: z.enum(["true", "false"]).optional(),
  includeInactive: z.enum(["true", "false"]).optional(),
});

function formatTrimmed(d: Prisma.Decimal): string {
  const s = d.toString();
  if (!s.includes(".")) return s;
  return s.replace(/\.?0+$/, "");
}

function formatMoney(d: Prisma.Decimal | null): string | null {
  return d === null ? null : d.toFixed(2);
}

function formatCatalogProduct(
  p: {
    id: string;
    brand: string;
    name: string;
    category: string;
    isLoosePreset: boolean;
    defaultGstRatePct: Prisma.Decimal;
    hsnCode: string | null;
    variants: Array<{
      id: string;
      packLabel: string;
      unit: string;
      barcode: string | null;
      referenceMrp: Prisma.Decimal | null;
    }>;
  },
) {
  return {
    id: p.id,
    brand: p.brand,
    name: p.name,
    category: p.category,
    isLoosePreset: p.isLoosePreset,
    defaultGstRatePct: formatTrimmed(p.defaultGstRatePct),
    hsnCode: p.hsnCode,
    variants: p.variants.map((v) => ({
      id: v.id,
      packLabel: v.packLabel,
      unit: v.unit,
      barcode: v.barcode,
      referenceMrp: formatMoney(v.referenceMrp),
    })),
  };
}

function formatStoreProduct(
  p: {
    id: string;
    businessId: string;
    catalogVariantId: string | null;
    itemType: string;
    brand: string | null;
    name: string;
    packLabel: string | null;
    category: string | null;
    barcode: string | null;
    hsnCode: string | null;
    baseUnit: string;
    currentQty: Prisma.Decimal;
    mrp: Prisma.Decimal | null;
    sellingPrice: Prisma.Decimal;
    lastPurchasePrice: Prisma.Decimal | null;
    purchasePriceIsTaxInclusive: boolean;
    gstRatePct: Prisma.Decimal;
    priceIsTaxInclusive: boolean;
    lowStockThreshold: Prisma.Decimal | null;
    trackExpiry: boolean;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
  },
  role: Role,
) {
  const isLowStock =
    p.lowStockThreshold !== null && p.currentQty.lte(p.lowStockThreshold);
  const base = {
    id: p.id,
    businessId: p.businessId,
    catalogVariantId: p.catalogVariantId,
    itemType: p.itemType,
    brand: p.brand,
    name: p.name,
    packLabel: p.packLabel,
    category: p.category,
    barcode: p.barcode,
    hsnCode: p.hsnCode,
    baseUnit: p.baseUnit,
    currentQty: formatTrimmed(p.currentQty),
    mrp: formatMoney(p.mrp),
    sellingPrice: formatMoney(p.sellingPrice)!,
    gstRatePct: formatTrimmed(p.gstRatePct),
    priceIsTaxInclusive: p.priceIsTaxInclusive,
    lowStockThreshold:
      p.lowStockThreshold === null ? null : formatTrimmed(p.lowStockThreshold),
    isLowStock,
    trackExpiry: p.trackExpiry,
    isActive: p.isActive,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
  if (role === "EMPLOYEE") return base;
  return {
    ...base,
    lastPurchasePrice: formatMoney(p.lastPurchasePrice),
    purchasePriceIsTaxInclusive: p.purchasePriceIsTaxInclusive,
  };
}

function formatMovement(m: {
  id: string;
  businessId: string;
  storeProductId: string;
  deltaQty: Prisma.Decimal;
  unitCost: Prisma.Decimal | null;
  costIsTaxInclusive: boolean | null;
  reason: string;
  note: string | null;
  expiryDate: Date | null;
  createdAt: Date;
  createdBy: { id: string; name: string; loginId: string | null };
}) {
  return {
    id: m.id,
    businessId: m.businessId,
    storeProductId: m.storeProductId,
    deltaQty: formatTrimmed(m.deltaQty),
    unitCost: formatMoney(m.unitCost),
    costIsTaxInclusive: m.costIsTaxInclusive,
    reason: m.reason,
    note: m.note,
    expiryDate: m.expiryDate,
    createdAt: m.createdAt,
    createdBy: m.createdBy,
  };
}

function baseUnitForCatalogVariant(
  isLoosePreset: boolean,
  unit: string,
): "pcs" | "kg" | "L" {
  if (isLoosePreset && (unit === "kg" || unit === "L" || unit === "pcs")) {
    return unit;
  }
  return "pcs";
}

export function catalogRouter(db: PrismaClient, authenticate: RequestHandler) {
  const router = Router();
  router.use(authenticate);
  router.get("/search", async (req, res) => {
    const member = await db.businessMember.findFirst({
      where: {
        userId: res.locals.userId,
        isActive: true,
        role: { in: ["OWNER", "MANAGER"] },
        business: { archivedAt: null },
      },
      select: { role: true },
    });
    if (!member) return fail(res, 403, "FORBIDDEN");

    const { q, barcode, looseOnly } = catalogQuery.parse(req.query);
    if (barcode) {
      const variant = await db.catalogVariant.findUnique({
        where: { barcode },
        include: { catalogProduct: true },
      });
      if (!variant) {
        return send(res, { barcodeMatch: null, items: [] });
      }
      const grouped = formatCatalogProduct({
        ...variant.catalogProduct,
        variants: [variant],
      });
      return send(res, { barcodeMatch: grouped, items: [grouped] });
    }

    const where: Prisma.CatalogProductWhereInput = {};
    if (looseOnly === "true") where.isLoosePreset = true;
    if (q) {
      const tokens = q.split(/\s+/).filter(Boolean);
      where.AND = tokens.map((tok) => ({
        OR: [
          { brand: { contains: tok, mode: "insensitive" } },
          { name: { contains: tok, mode: "insensitive" } },
          { category: { contains: tok, mode: "insensitive" } },
          {
            variants: {
              some: { packLabel: { contains: tok, mode: "insensitive" } },
            },
          },
        ],
      }));
    }
    const products = await db.catalogProduct.findMany({
      where,
      include: {
        variants: { orderBy: [{ unit: "asc" }, { packLabel: "asc" }] },
      },
      orderBy: [{ brand: "asc" }, { name: "asc" }],
      take: 20,
    });
    send(res, {
      barcodeMatch: null,
      items: products.map(formatCatalogProduct),
    });
  });
  return router;
}

export function attachInventoryRoutes(
  router: Router,
  db: PrismaClient,
  manager: RequestHandler,
) {
  router.get("/:id/products", async (req, res) => {
    const query = productListQuery.parse(req.query);
    const businessId = res.locals.member.businessId as string;
    const role = res.locals.member.role as Role;
    const includeInactive =
      role !== "EMPLOYEE" && query.includeInactive === "true";

    const where: Prisma.StoreProductWhereInput = { businessId };
    if (!includeInactive) where.isActive = true;
    if (query.type) where.itemType = query.type;
    if (query.q) {
      where.OR = [
        { brand: { contains: query.q, mode: "insensitive" } },
        { name: { contains: query.q, mode: "insensitive" } },
        { packLabel: { contains: query.q, mode: "insensitive" } },
        { category: { contains: query.q, mode: "insensitive" } },
        { barcode: { contains: query.q, mode: "insensitive" } },
      ];
    }

    const rows = await db.storeProduct.findMany({
      where,
      orderBy: [{ name: "asc" }, { packLabel: "asc" }, { id: "asc" }],
    });
    const filtered =
      query.lowStock === "true"
        ? rows.filter(
            (r) =>
              r.lowStockThreshold !== null &&
              r.currentQty.lte(r.lowStockThreshold),
          )
        : rows;
    send(
      res,
      filtered.map((r) => formatStoreProduct(r, role)),
    );
  });

  router.post("/:id/inventory/stock-in", manager, async (req, res) => {
    const input = stockInBody.parse(req.body);
    const businessId = res.locals.member.businessId as string;
    const actorId = res.locals.userId as string;
    const role = res.locals.member.role as Role;

    const result = await db.$transaction(async (tx) => {
      const biz = await tx.business.findUniqueOrThrow({
        where: { id: businessId },
        select: { isGstRegistered: true },
      });

      const postStockInCostAndJournal = async (params: {
        productId: string;
        productName: string;
        prevQty: Prisma.Decimal;
        prevAvg: Prisma.Decimal | null;
        unitCostEntered: Prisma.Decimal | null | undefined;
        costIsTaxInclusive: boolean;
        gstRatePct: Prisma.Decimal;
        movementId: string;
      }) => {
        if (!params.unitCostEntered || !params.unitCostEntered.gt(0)) return;
        const hundred = new Prisma.Decimal(100);
        const halfUp = Prisma.Decimal.ROUND_HALF_UP;
        let exGstLine: Prisma.Decimal;
        let gstLine: Prisma.Decimal;
        let incGstLine: Prisma.Decimal;
        if (params.costIsTaxInclusive) {
          incGstLine = params.unitCostEntered
            .mul(input.qty)
            .toDecimalPlaces(2, halfUp);
          exGstLine = incGstLine
            .mul(hundred)
            .div(hundred.plus(params.gstRatePct))
            .toDecimalPlaces(2, halfUp);
          gstLine = incGstLine.minus(exGstLine);
        } else {
          exGstLine = params.unitCostEntered
            .mul(input.qty)
            .toDecimalPlaces(2, halfUp);
          gstLine = exGstLine
            .mul(params.gstRatePct)
            .div(hundred)
            .toDecimalPlaces(2, halfUp);
          incGstLine = exGstLine.plus(gstLine);
        }
        const invTotal = biz.isGstRegistered ? exGstLine : incGstLine;
        const landedUnitCost = invTotal
          .div(input.qty)
          .toDecimalPlaces(4, halfUp);
        const nextAvg = computeWeightedAvgCost(
          params.prevQty,
          params.prevAvg,
          input.qty,
          landedUnitCost,
        );
        await tx.storeProduct.update({
          where: { id: params.productId },
          data: { avgUnitCost: nextAvg },
        });
        if (invTotal.gt(0)) {
          const jLines: JournalLineInput[] = [];
          if (input.fundingSource === "OPENING_STOCK") {
            jLines.push({ accountCode: "1200", debit: invTotal });
            jLines.push({ accountCode: "3010", credit: invTotal });
          } else {
            const creditCode = input.fundingSource === "CASH" ? "1010" : "1020";
            jLines.push({ accountCode: "1200", debit: invTotal });
            if (biz.isGstRegistered && gstLine.gt(0)) {
              jLines.push({ accountCode: "1300", debit: gstLine });
              jLines.push({
                accountCode: creditCode,
                credit: invTotal.plus(gstLine),
              });
            } else {
              jLines.push({ accountCode: creditCode, credit: invTotal });
            }
          }
          await postJournalEntry(tx, {
            businessId,
            entryDate: new Date(),
            sourceType:
              input.fundingSource === "OPENING_STOCK"
                ? "OPENING_BALANCE"
                : "PURCHASE",
            sourceId: params.movementId,
            description: `Stock-in: ${params.productName}`,
            createdByUserId: actorId,
            lines: jLines,
          });
        }
      };

      if (input.mode === "CATALOG") {
        const variant = await tx.catalogVariant.findUnique({
          where: { id: input.catalogVariantId },
          include: { catalogProduct: true },
        });
        if (!variant) return { error: { status: 404, code: "NOT_FOUND" } };
        const parent = variant.catalogProduct;
        const existing = await tx.storeProduct.findUnique({
          where: {
            businessId_catalogVariantId: {
              businessId,
              catalogVariantId: variant.id,
            },
          },
        });
        let product;
        let created = false;
        if (existing) {
          product = await tx.storeProduct.update({
            where: { id: existing.id },
            data: {
              currentQty: { increment: input.qty },
              sellingPrice: input.sellingPrice,
              priceIsTaxInclusive: input.priceIsTaxInclusive,
              gstRatePct: input.gstRatePct ?? existing.gstRatePct,
              mrp: input.mrp === undefined ? existing.mrp : input.mrp,
              lastPurchasePrice:
                input.lastPurchasePrice === undefined
                  ? existing.lastPurchasePrice
                  : input.lastPurchasePrice,
              purchasePriceIsTaxInclusive:
                input.lastPurchasePrice === undefined
                  ? existing.purchasePriceIsTaxInclusive
                  : input.purchasePriceIsTaxInclusive,
              lowStockThreshold:
                input.lowStockThreshold === undefined
                  ? existing.lowStockThreshold
                  : input.lowStockThreshold,
              trackExpiry: input.trackExpiry ?? existing.trackExpiry,
              isActive: true,
            },
          });
        } else {
          created = true;
          product = await tx.storeProduct.create({
            data: {
              businessId,
              catalogVariantId: variant.id,
              itemType: parent.isLoosePreset ? "LOOSE" : "PACKAGED",
              brand: parent.brand,
              name: parent.name,
              packLabel: variant.packLabel,
              category: parent.category,
              barcode: variant.barcode,
              hsnCode: parent.hsnCode,
              baseUnit: baseUnitForCatalogVariant(
                parent.isLoosePreset,
                variant.unit,
              ),
              currentQty: input.qty,
              mrp: input.mrp ?? variant.referenceMrp,
              sellingPrice: input.sellingPrice,
              lastPurchasePrice: input.lastPurchasePrice ?? null,
              purchasePriceIsTaxInclusive: input.purchasePriceIsTaxInclusive,
              gstRatePct: input.gstRatePct ?? parent.defaultGstRatePct,
              priceIsTaxInclusive: input.priceIsTaxInclusive,
              lowStockThreshold: input.lowStockThreshold ?? null,
              trackExpiry: input.trackExpiry ?? false,
              isActive: true,
            },
          });
        }
        const movement = await tx.stockMovement.create({
          data: {
            businessId,
            storeProductId: product.id,
            deltaQty: input.qty,
            unitCost: input.lastPurchasePrice ?? null,
            costIsTaxInclusive:
              input.lastPurchasePrice !== undefined &&
              input.lastPurchasePrice !== null
                ? input.purchasePriceIsTaxInclusive
                : null,
            reason: "STOCK_IN",
            note: input.note ?? null,
            expiryDate: input.expiryDate ?? null,
            createdByUserId: actorId,
          },
          include: {
            createdBy: { select: { id: true, name: true, loginId: true } },
          },
        });
        await tx.auditLog.create({
          data: {
            businessId,
            actorId,
            targetId: product.id,
            action: "inventory.stock_in",
          },
        });
        await postStockInCostAndJournal({
          productId: product.id,
          productName: product.name,
          prevQty: existing ? existing.currentQty : new Prisma.Decimal(0),
          prevAvg: existing
            ? (existing.avgUnitCost ?? existing.lastPurchasePrice)
            : null,
          unitCostEntered: input.lastPurchasePrice,
          costIsTaxInclusive: input.purchasePriceIsTaxInclusive,
          gstRatePct: product.gstRatePct,
          movementId: movement.id,
        });
        return { product, movement, created };
      }

      if (input.mode === "LOOSE") {
        let product;
        let prevQty = new Prisma.Decimal(0);
        let prevAvg: Prisma.Decimal | null = null;
        let created = false;
        if (input.storeProductId) {
          const existing = await tx.storeProduct.findFirst({
            where: {
              id: input.storeProductId,
              businessId,
              itemType: "LOOSE",
            },
          });
          if (!existing) return { error: { status: 404, code: "NOT_FOUND" } };
          prevQty = existing.currentQty;
          prevAvg = existing.avgUnitCost ?? existing.lastPurchasePrice;
          product = await tx.storeProduct.update({
            where: { id: existing.id },
            data: {
              currentQty: { increment: input.qty },
              sellingPrice: input.sellingPrice,
              priceIsTaxInclusive: input.priceIsTaxInclusive,
              gstRatePct: input.gstRatePct,
              lastPurchasePrice:
                input.lastPurchasePrice === undefined
                  ? existing.lastPurchasePrice
                  : input.lastPurchasePrice,
              purchasePriceIsTaxInclusive:
                input.lastPurchasePrice === undefined
                  ? existing.purchasePriceIsTaxInclusive
                  : input.purchasePriceIsTaxInclusive,
              lowStockThreshold:
                input.lowStockThreshold === undefined
                  ? existing.lowStockThreshold
                  : input.lowStockThreshold,
              trackExpiry: input.trackExpiry ?? existing.trackExpiry,
              isActive: true,
            },
          });
        } else {
          if (!input.name) {
            return { error: { status: 400, code: "INVALID_INPUT" } };
          }
          created = true;
          product = await tx.storeProduct.create({
            data: {
              businessId,
              catalogVariantId: null,
              itemType: "LOOSE",
              brand: input.brand ?? null,
              name: input.name,
              packLabel: `Loose (${input.baseUnit})`,
              category: input.category ?? "Loose Staples",
              barcode: null,
              hsnCode: null,
              baseUnit: input.baseUnit,
              currentQty: input.qty,
              mrp: null,
              sellingPrice: input.sellingPrice,
              lastPurchasePrice: input.lastPurchasePrice ?? null,
              purchasePriceIsTaxInclusive: input.purchasePriceIsTaxInclusive,
              gstRatePct: input.gstRatePct,
              priceIsTaxInclusive: input.priceIsTaxInclusive,
              lowStockThreshold: input.lowStockThreshold ?? null,
              trackExpiry: input.trackExpiry ?? false,
              isActive: true,
            },
          });
        }
        const movement = await tx.stockMovement.create({
          data: {
            businessId,
            storeProductId: product.id,
            deltaQty: input.qty,
            unitCost: input.lastPurchasePrice ?? null,
            costIsTaxInclusive:
              input.lastPurchasePrice !== undefined &&
              input.lastPurchasePrice !== null
                ? input.purchasePriceIsTaxInclusive
                : null,
            reason: "STOCK_IN",
            note: input.note ?? null,
            expiryDate: input.expiryDate ?? null,
            createdByUserId: actorId,
          },
          include: {
            createdBy: { select: { id: true, name: true, loginId: true } },
          },
        });
        await tx.auditLog.create({
          data: {
            businessId,
            actorId,
            targetId: product.id,
            action: "inventory.stock_in",
          },
        });
        await postStockInCostAndJournal({
          productId: product.id,
          productName: product.name,
          prevQty,
          prevAvg,
          unitCostEntered: input.lastPurchasePrice,
          costIsTaxInclusive: input.purchasePriceIsTaxInclusive,
          gstRatePct: product.gstRatePct,
          movementId: movement.id,
        });
        return { product, movement, created };
      }

      // NEW_PACKAGED: strictly store-only (never inserts into global CatalogProduct).
      const product = await tx.storeProduct.create({
        data: {
          businessId,
          catalogVariantId: null,
          itemType: "PACKAGED",
          brand: input.brand,
          name: input.name,
          packLabel: input.packLabel,
          category: input.category ?? null,
          barcode: input.barcode ?? null,
          hsnCode: input.hsnCode ?? null,
          baseUnit: input.baseUnit,
          currentQty: input.qty,
          mrp: input.mrp ?? null,
          sellingPrice: input.sellingPrice,
          lastPurchasePrice: input.lastPurchasePrice ?? null,
          purchasePriceIsTaxInclusive: input.purchasePriceIsTaxInclusive,
          gstRatePct: input.gstRatePct,
          priceIsTaxInclusive: input.priceIsTaxInclusive,
          lowStockThreshold: input.lowStockThreshold ?? null,
          trackExpiry: input.trackExpiry,
          isActive: true,
        },
      });
      const movement = await tx.stockMovement.create({
        data: {
          businessId,
          storeProductId: product.id,
          deltaQty: input.qty,
          unitCost: input.lastPurchasePrice ?? null,
          costIsTaxInclusive:
            input.lastPurchasePrice !== undefined &&
            input.lastPurchasePrice !== null
              ? input.purchasePriceIsTaxInclusive
              : null,
          reason: "STOCK_IN",
          note: input.note ?? null,
          expiryDate: input.expiryDate ?? null,
          createdByUserId: actorId,
        },
        include: {
          createdBy: { select: { id: true, name: true, loginId: true } },
        },
      });
      await tx.auditLog.create({
        data: {
          businessId,
          actorId,
          targetId: product.id,
          action: "inventory.stock_in",
        },
      });
      await postStockInCostAndJournal({
        productId: product.id,
        productName: product.name,
        prevQty: new Prisma.Decimal(0),
        prevAvg: null,
        unitCostEntered: input.lastPurchasePrice,
        costIsTaxInclusive: input.purchasePriceIsTaxInclusive,
        gstRatePct: product.gstRatePct,
        movementId: movement.id,
      });
      return { product, movement, created: true };
    });

    if ("error" in result && result.error) {
      return fail(res, result.error.status, result.error.code);
    }
    send(
      res,
      {
        created: result.created,
        product: formatStoreProduct(result.product, role),
        movement: formatMovement(result.movement),
      },
      result.created ? 201 : 200,
    );
  });

  router.patch("/:id/products/:productId", manager, async (req, res) => {
    const productId = z.uuid().parse(req.params.productId);
    const input = productPatchBody.parse(req.body);
    const businessId = res.locals.member.businessId as string;
    const actorId = res.locals.userId as string;
    const role = res.locals.member.role as Role;

    const updated = await db.$transaction(async (tx) => {
      const existing = await tx.storeProduct.findFirst({
        where: { id: productId, businessId },
      });
      if (!existing) return null;
      const product = await tx.storeProduct.update({
        where: { id: existing.id },
        data: input,
      });
      await tx.auditLog.create({
        data: {
          businessId,
          actorId,
          targetId: product.id,
          action: "product.updated",
        },
      });
      return product;
    });
    if (!updated) return fail(res, 404, "NOT_FOUND");
    send(res, formatStoreProduct(updated, role));
  });

  router.post("/:id/products/:productId/adjust", manager, async (req, res) => {
    const productId = z.uuid().parse(req.params.productId);
    const input = adjustBody.parse(req.body);
    const businessId = res.locals.member.businessId as string;
    const actorId = res.locals.userId as string;
    const role = res.locals.member.role as Role;

    const result = await db
      .$transaction(async (tx) => {
        const existing = await tx.storeProduct.findFirst({
          where: { id: productId, businessId },
        });
        if (!existing) return { error: { status: 404, code: "NOT_FOUND" } };
        const product = await tx.storeProduct.update({
          where: { id: existing.id },
          data: { currentQty: { increment: input.deltaQty } },
        });
        if (product.currentQty.isNegative() && !input.allowNegative) {
          throw Object.assign(new Error("Insufficient stock"), {
            code: "INSUFFICIENT_STOCK",
          });
        }
        const movement = await tx.stockMovement.create({
          data: {
            businessId,
            storeProductId: product.id,
            deltaQty: input.deltaQty,
            reason: input.reason,
            note: input.note,
            createdByUserId: actorId,
          },
          include: {
            createdBy: { select: { id: true, name: true, loginId: true } },
          },
        });
        await tx.auditLog.create({
          data: {
            businessId,
            actorId,
            targetId: product.id,
            action:
              input.reason === "DAMAGE"
                ? "inventory.damage"
                : "inventory.adjusted",
          },
        });
        const unitCost = existing.avgUnitCost ?? existing.lastPurchasePrice;
        if (unitCost && unitCost.gt(0)) {
          const val = unitCost
            .mul(input.deltaQty.abs())
            .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
          if (val.gt(0)) {
            await postJournalEntry(tx, {
              businessId,
              entryDate: new Date(),
              sourceType: "STOCK_ADJUSTMENT",
              sourceId: movement.id,
              description: `${input.reason}: ${existing.name}`,
              createdByUserId: actorId,
              lines: input.deltaQty.isNegative()
                ? [
                    { accountCode: "5020", debit: val },
                    { accountCode: "1200", credit: val },
                  ]
                : [
                    { accountCode: "1200", debit: val },
                    { accountCode: "4020", credit: val },
                  ],
            });
          }
        }
        return { product, movement };
      })
      .catch((err: unknown) => {
        if (
          err instanceof Error &&
          (err as { code?: string }).code === "INSUFFICIENT_STOCK"
        ) {
          return { error: { status: 409, code: "INSUFFICIENT_STOCK" } };
        }
        throw err;
      });

    if ("error" in result && result.error) {
      return fail(res, result.error.status, result.error.code);
    }
    send(res, {
      product: formatStoreProduct(result.product, role),
      movement: formatMovement(result.movement),
    });
  });

  router.get("/:id/products/:productId/movements", manager, async (req, res) => {
    const productId = z.uuid().parse(req.params.productId);
    const businessId = res.locals.member.businessId as string;
    const product = await db.storeProduct.findFirst({
      where: { id: productId, businessId },
      select: { id: true },
    });
    if (!product) return fail(res, 404, "NOT_FOUND");
    const movements = await db.stockMovement.findMany({
      where: { businessId, storeProductId: productId },
      include: {
        createdBy: { select: { id: true, name: true, loginId: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    send(res, movements.map(formatMovement));
  });
}
