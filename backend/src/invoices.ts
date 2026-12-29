import { Router, type ErrorRequestHandler } from "express";
import { Prisma, type PrismaClient, type Sale } from "@prisma/client";
import { z } from "zod";
import { send, fail } from "./http.js";
import { checkout, settle, sale, payment, Refused } from "./billing.js";
import { returnsRouter } from "./returns.js";
import { parked } from "./parked.js";
import { amountToIndianWords } from "./amountToWords.js";
import { invoicePdf } from "./invoicePdf.js";
function summary(s: Sale) {
  const due = s.cancelledAt
    ? "0.00"
    : new (Prisma.Decimal.clone({ precision: 40 }))(s.total.toFixed(2))
        .minus(s.paid.toFixed(2))
        .toFixed(2);
  return {
    id: s.id,
    number: s.number,
    customer: s.customer,
    customerId: s.customerId,
    dueDate: s.dueDate?.toISOString().slice(0, 10),
    seller: s.seller,
    address: s.address,
    originalTotal: s.originalTotal?.toFixed(2),
    total: s.total.toFixed(2),
    paid: s.paid.toFixed(2),
    cashTendered: s.cashTendered?.toFixed(2),
    cashChange: s.cashChange.toFixed(2),
    due,
    createdAt: s.createdAt,
    reason: s.reason,
    cancelledAt: s.cancelledAt,
    status: s.cancelledAt
      ? "Cancelled"
      : s.total.eq(s.paid)
        ? "Paid"
        : s.paid.isZero()
          ? "Credit"
          : "Partial",
  };
}
export async function detail(db: PrismaClient, businessId: string, id: string) {
  const s = await db.sale.findFirstOrThrow({
    where: { businessId, id },
    include: {
      notes: {
        orderBy: { createdAt: "desc" },
        include: { replacement: { select: { number: true } } },
      },
      replacements: { select: { number: true, saleId: true } },
      cancellations: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          status: true,
          createdAt: true,
          reason: true,
          decidedAt: true,
        },
      },
      items: { orderBy: { productId: "asc" } },
      payments: { orderBy: { createdAt: "asc" } },
    },
  });
  return {
    ...summary(s),
    cancellations: s.cancellations,
    exchangeSource: s.replacements[0],
    notes: s.notes.map((n) => ({
      number: n.number,
      reason: n.reason,
      lines: n.lines,
      createdAt: n.createdAt,
      replacementId: n.replacementId,
      replacement: n.replacement?.number,
      amount: n.amount.toFixed(2),
      reduced: n.reduced.toFixed(2),
      restored: n.restored.toFixed(2),
      applied: n.applied.toFixed(2),
      refund: n.refund.toFixed(2),
      collected: n.collected.toFixed(2),
      method: n.method,
    })),
    sellerPhone: s.sellerPhone,
    sellerGstin: s.sellerGstin,
    receiptTagline: s.receiptTagline,
    receiptFooter: s.receiptFooter,
    amountWords: amountToIndianWords(
      BigInt(s.total.toFixed(2).replace(".", "")),
    ),
    items: s.items.map((i) => ({
      productId: i.productId,
      remaining: i.quantity.minus(i.returned).toFixed(),
      name: i.name,
      sku: i.sku,
      unit: i.unit,
      price: i.price.toFixed(2),
      quantity: i.quantity.toFixed(),
      taxRate: i.taxRate.toFixed(),
      tax: i.tax.toFixed(2),
      discount: i.discount.toFixed(2),
      amount: i.amount.toFixed(2),
    })),
    payments: s.payments.map((p) => ({
      id: p.id,
      method: p.method,
      amount: p.amount.toFixed(2),
      createdAt: p.createdAt,
      reversalOf: p.reversalOf,
    })),
  };
}
export type Invoice = Awaited<ReturnType<typeof detail>>;
export function invoices(db: PrismaClient) {
  const router = Router();
  router.use((_req, res, next) => {
    res.locals.scope = {
      businessId: res.locals.member.businessId,
      actorId: res.locals.userId,
    };
    res.set("Cache-Control", "no-store");
    next();
  });
  router.use("/parked", parked(db));
  router.use(returnsRouter(db));
  router.get("/", async (req, res) => {
    const { q, page, scope } = z
      .strictObject({
        scope: z
          .enum([
            "all",
            "named",
            "outstanding",
            "overdue",
            "paid",
            "partial",
            "credit",
            "cancelled",
            "requests",
            "returns",
          ])
          .default("all"),
        q: z.string().trim().max(120).default(""),
        page: z.coerce.number().int().positive().max(100000).default(1),
      })
      .parse(req.query);
    const search = {
      contains: q.replace(/[\\%_]/g, "\\$&"),
      mode: "insensitive" as const,
    };
    const where = {
      businessId: res.locals.scope.businessId,
      cancellations:
        scope === "requests" ? { some: { status: "PENDING" } } : undefined,
      originalTotal: scope === "returns" ? { not: null } : undefined,
      dueDate:
        scope === "overdue"
          ? {
              lt: new Date(
                new Date().toLocaleDateString("sv-SE", {
                  timeZone: "Asia/Kolkata",
                }),
              ),
            }
          : undefined,
      customer: scope === "named" ? { not: "" } : undefined,
      cancelledAt:
        scope === "cancelled"
          ? { not: null }
          : ["outstanding", "overdue", "paid", "partial", "credit"].includes(
                scope,
              )
            ? null
            : undefined,
      paid:
        scope === "paid"
          ? { equals: db.sale.fields.total }
          : scope === "partial"
            ? { gt: 0, lt: db.sale.fields.total }
            : scope === "credit"
              ? { equals: 0, lt: db.sale.fields.total }
              : scope === "outstanding" || scope === "overdue"
                ? { lt: db.sale.fields.total }
                : undefined,
      OR: q
        ? [
            { number: search },
            { customer: search },
            { items: { some: { OR: [{ name: search }, { sku: search }] } } },
          ]
        : undefined,
    };
    const [count, rows] = await db.$transaction([
      db.sale.count({ where }),
      db.sale.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 20,
        skip: 20 * (page - 1),
      }),
    ]);
    send(res, { count, rows: rows.map(summary) });
  });
  router.post("/", async (req, res) => {
    const input = sale.parse(req.body);
    const id = await db.$transaction(
      (tx) => checkout(tx, res.locals.scope, input),
      { timeout: 15000 },
    );
    send(res, await detail(db, res.locals.scope.businessId, id), 201);
  });
  router.get("/:id", async (req, res) =>
    send(
      res,
      await detail(
        db,
        res.locals.scope.businessId,
        z.uuid().parse(req.params.id),
      ),
    ),
  );
  router.get("/:id/pdf", async (req, res) => {
    const bill = await detail(
      db,
      res.locals.scope.businessId,
      z.uuid().parse(req.params.id),
    );
    const format = z
      .enum(["A4", "58", "80"])
      .default("A4")
      .parse(req.query.format);
    const pdf = await invoicePdf(bill, format);
    res
      .attachment(
        bill.number + (format === "A4" ? "" : "-" + format + "mm") + ".pdf",
      )
      .send(pdf);
  });
  router.post(["/:id/payments", "/:id/cancel"], async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const cancel = req.path
      .replace(/\/$/, "")
      .toLowerCase()
      .endsWith("/cancel");
    if (cancel && !["OWNER", "MANAGER"].includes(res.locals.member.role))
      return fail(res, 403, "FORBIDDEN");
    const input = cancel
      ? z
          .strictObject({ reason: z.string().trim().min(1).max(200) })
          .parse(req.body)
      : payment.parse(req.body);
    await db.$transaction((tx) => settle(tx, res.locals.scope, id, input), {
      timeout: 15000,
    });
    send(res, await detail(db, res.locals.scope.businessId, id));
  });
  const errors: ErrorRequestHandler = (err, _req, res, next) => {
    if (err instanceof Refused) return fail(res, 409, err.message);
    next(err);
  };
  router.use(errors);
  return router;
}
