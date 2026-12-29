import { Router } from "express";
import { Prisma, type PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { send, fail } from "./http.js";

const D = Prisma.Decimal.clone({ precision: 48 });
const method = z.enum(["BANK", "CASH", "CARD", "UPI"]);
const label = z.string().trim().min(1).max(80);
const reason = z.string().trim().min(1).max(300);
const create = z.strictObject({
  requestId: z.uuid(),
  category: label,
  subcategory: label.optional(),
  description: reason,
  date: z.iso.date().refine((v) => v >= "1000-01-01" && v <= "9998-12-31"),
  amount: z
    .string()
    .regex(/^\d{1,12}(\.\d{1,2})?$/)
    .refine((v) => new D(v).gt(0)),
  method,
  receipt: z.base64().max(1398104).optional(),
  cadence: z.enum(["WEEKLY", "MONTHLY"]).optional(),
});
const filters = z
  .strictObject({
    month: z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/),
    day: z.iso.date().optional(),
    categoryId: z.uuid().optional(),
    method: method.optional(),
    status: z.enum(["POSTED", "PENDING", "REJECTED", "VOID"]).optional(),
    q: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    export: z.literal("csv").optional(),
  })
  .refine((f) => !f.day || f.day.startsWith(f.month + "-"));
const names = { select: { name: true } };
const details = {
  category: { select: { name: true } },
  actor: names,
  reviewer: names,
  voider: names,
};
const omit = { receipt: true } as const;

export function nextDue(date: Date, cadence: string, anchor: number) {
  const next = new Date(date);
  if (cadence === "WEEKLY") next.setUTCDate(next.getUTCDate() + 7);
  else {
    next.setUTCMonth(next.getUTCMonth() + 2, 0);
    next.setUTCDate(Math.min(anchor, next.getUTCDate()));
  }
  return next;
}
async function photo(encoded: string) {
  const bytes = Buffer.from(encoded, "base64");
  if (
    bytes.length > 1048576 ||
    !(
      bytes.subarray(0, 3).toString("hex") === "ffd8ff" ||
      bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
    )
  )
    return null;
  try {
    const image = sharp(bytes, {
      limitInputPixels: 16000000,
      failOn: "warning",
    });
    const info = await image.metadata();
    if (!["png", "jpeg"].includes(info.format) || (info.pages ?? 1) !== 1)
      return null;
    const output = await image
      .rotate()
      .resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "white" })
      .jpeg({ quality: 85 })
      .toBuffer();
    return output.length <= 1048576 ? new Uint8Array(output) : null;
  } catch {
    return null;
  }
}
export function expenses(db: PrismaClient, personal = false) {
  const router = Router();
  router.post("/", async (req, res) => {
    const { businessId, actorId } = res.locals.scope;
    const {
      category: name,
      date,
      receipt,
      cadence,
      ...data
    } = create.parse(req.body);
    if (personal && cadence) return fail(res, 403, "FORBIDDEN");
    const bytes = receipt === undefined ? null : await photo(receipt);
    if (receipt !== undefined && !bytes)
      return fail(res, 400, "INVALID_OR_OVERSIZED_RECEIPT");
    const normalized = name.toLowerCase();
    const result = await db.$transaction(async (tx) => {
      const c = await tx.expenseCategory.upsert({
        where: { businessId_normalized: { businessId, normalized } },
        create: { name, businessId, normalized },
        update: {},
      });
      const when = new Date(date);
      const expense = await tx.expense.create({
        data: {
          businessId,
          actorId,
          categoryId: c.id,
          date: when,
          ...data,
          status: personal ? "PENDING" : "POSTED",
          cadence,
          nextDate: cadence ? nextDue(when, cadence, when.getUTCDate()) : null,
          receipt: bytes,
          hasReceipt: !!bytes,
        },
        omit,
      });
      await tx.auditLog.create({
        data: {
          businessId,
          actorId,
          action: personal ? "expense.requested" : "expense.recorded",
          targetId: expense.id,
        },
      });
      return expense;
    });
    send(res, result, 201);
  });
  router.get("/:id/receipt", async (req, res) => {
    const { businessId, actorId } = res.locals.scope;
    const row = await db.expense.findFirstOrThrow({
      where: {
        businessId,
        id: z.uuid().parse(req.params.id),
        actorId: personal ? actorId : undefined,
        hasReceipt: true,
      },
      select: { receipt: true },
    });
    send(res, {
      image:
        "data:image/jpeg;base64," +
        Buffer.from(row.receipt!).toString("base64"),
    });
  });
  router.get("/", async (req, res) => {
    const { businessId, actorId } = res.locals.scope;
    const f = filters.parse(req.query);
    if (personal && f.export) return fail(res, 403, "FORBIDDEN");
    const start = new Date(f.day ?? f.month + "-01"),
      end = new Date(start);
    if (f.day) end.setUTCDate(end.getUTCDate() + 1);
    else end.setUTCMonth(end.getUTCMonth() + 1);
    const search = {
      contains: f.q?.replace(/[\\%_]/g, "\\$&"),
      mode: "insensitive" as const,
    };
    const own = { businessId, actorId: personal ? actorId : undefined };
    const where: Prisma.ExpenseWhereInput = {
      ...own,
      date: { gte: start, lt: end },
      status: f.status,
      categoryId: f.categoryId,
      method: f.method,
      OR: f.q
        ? [
            { description: search },
            { subcategory: search },
            { category: { name: search } },
          ]
        : undefined,
    };
    const result = await db.$transaction(
      async (tx) => {
        const count = await tx.expense.count({ where });
        if (f.export && count > 10000) return null;
        const rows = await tx.expense.findMany({
          where,
          orderBy: [{ date: "desc" }, { createdAt: "desc" }, { id: "asc" }],
          skip: f.export ? 0 : (f.page - 1) * 25,
          take: f.export ? 10000 : 25,
          omit,
          include: details,
        });
        const categories = await tx.expenseCategory.findMany({
          where: { businessId, expenses: personal ? { some: own } : undefined },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        });
        const posted = {
          ...where,
          status: f.status && f.status !== "POSTED" ? { in: [] } : "POSTED",
        };
        const groups = await tx.expense.groupBy({
          by: ["categoryId", "method", "date"],
          where: posted,
          _sum: { amount: true },
          orderBy: { date: "desc" },
        });
        const totals = new Map<string, Prisma.Decimal>(),
          days = new Map<string, Prisma.Decimal>();
        let cash = new D(0),
          digital = new D(0);
        for (const g of groups) {
          const amount = g._sum!.amount!.toFixed(2),
            day = g.date.toISOString().slice(0, 10);
          if (g.method === "CASH") cash = cash.plus(amount);
          else digital = digital.plus(amount);
          totals.set(
            g.categoryId,
            (totals.get(g.categoryId) ?? new D(0)).plus(amount),
          );
          days.set(day, (days.get(day) ?? new D(0)).plus(amount));
        }
        const pending = await tx.expense.aggregate({
          where: { ...own, status: "PENDING" },
          _count: true,
          _min: { date: true },
        });
        return {
          pending: pending._count,
          firstPending: pending._min.date?.toISOString().slice(0, 7),
          count,
          cash: cash.toFixed(2),
          digital: digital.toFixed(2),
          total: cash.plus(digital).toFixed(2),
          daily: Array.from(days, ([date, amount]) => ({
            date,
            total: amount.toFixed(2),
          })),
          categories: categories.map((c) => ({
            ...c,
            total: totals.get(c.id)?.toFixed(2) ?? "0.00",
          })),
          rows: rows.map((r) => ({ ...r, amount: r.amount.toFixed(2) })),
        };
      },
      { isolationLevel: "RepeatableRead", timeout: 15000 },
    );
    if (!result) return fail(res, 400, "NARROW_FILTERS_TO_10000_ROWS");
    send(res, result);
  });
  if (personal) return router;
  router.get("/recurring", async (_req, res) => {
    const { businessId } = res.locals.scope;
    const rows = await db.expense.findMany({
      where: { businessId, status: "POSTED", nextDate: { not: null } },
      orderBy: { nextDate: "asc" },
      include: details,
      omit,
    });
    send(res, rows);
  });
  router.post("/:id/decision", async (req, res) => {
    const { businessId, actorId } = res.locals.scope,
      id = z.uuid().parse(req.params.id);
    const decision = z
      .discriminatedUnion("status", [
        z.strictObject({ status: z.literal("POSTED") }),
        z.strictObject({ status: z.literal("REJECTED"), reason }),
        z.strictObject({ status: z.literal("VOID"), reason }),
      ])
      .parse(req.body);
    const voiding = decision.status === "VOID";
    if (voiding && res.locals.member.role !== "OWNER")
      return fail(res, 403, "FORBIDDEN");
    const updated = await db.$transaction(async (tx) => {
      const result = await tx.expense.updateMany({
        where: {
          businessId,
          id,
          status: voiding ? "POSTED" : "PENDING",
          actorId: voiding ? undefined : { not: actorId },
        },
        data:
          decision.status === "VOID"
            ? {
                status: "VOID",
                voidReason: decision.reason,
                voidedAt: new Date(),
                voiderId: actorId,
                nextDate: null,
              }
            : {
                status: decision.status,
                reviewerId: actorId,
                reviewedAt: new Date(),
                reviewReason:
                  decision.status === "REJECTED" ? decision.reason : null,
              },
      });
      if (result.count)
        await tx.auditLog.create({
          data: {
            businessId,
            actorId,
            action: "expense." + decision.status.toLowerCase(),
            targetId: id,
          },
        });
      return result.count;
    });
    if (!updated) return fail(res, 409, "CHECK_EXPENSE_STATUS_OR_REVIEWER");
    send(res, null);
  });
  router.post("/:id/schedule", async (req, res) => {
    const { businessId, actorId } = res.locals.scope,
      id = z.uuid().parse(req.params.id);
    const { action, due } = z
      .strictObject({ action: z.enum(["STOP", "CONFIRM"]), due: z.iso.date() })
      .parse(req.body);
    const when = new Date(due);
    if (
      action === "CONFIRM" &&
      due > new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" })
    )
      return fail(res, 409, "EXPENSE_NOT_DUE");
    const result = await db.$transaction(async (tx) => {
      const source = await tx.expense.findFirstOrThrow({
        where: { businessId, id },
        omit,
      });
      if (!source.cadence) return false;
      const updated = await tx.expense.updateMany({
        where: { id, businessId, nextDate: when, status: "POSTED" },
        data: {
          nextDate:
            action === "STOP"
              ? null
              : nextDue(when, source.cadence, source.date.getUTCDate()),
        },
      });
      if (!updated.count) return false;
      let targetId = id;
      if (action === "CONFIRM") {
        const { categoryId, subcategory, description, amount, method } = source;
        const row = await tx.expense.create({
          data: {
            businessId,
            actorId,
            categoryId,
            subcategory,
            description,
            amount,
            method,
            templateId: id,
            date: when,
            requestId: randomUUID(),
          },
          select: { id: true },
        });
        targetId = row.id;
      }
      await tx.auditLog.create({
        data: {
          businessId,
          actorId,
          action: action === "STOP" ? "expense.stopped" : "expense.repeated",
          targetId,
        },
      });
      return true;
    });
    if (!result) return fail(res, 409, "CHECK_SCHEDULE");
    send(res, null);
  });
  return router;
}
