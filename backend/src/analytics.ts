import { Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { fail, send } from "./http.js";
import {
  D,
  day,
  ist,
  periodBounds,
  bucket,
  record,
  summarize,
  type Bucket,
} from "./metrics.js";
import { stockSignals, type Note } from "./signals.js";

export function analytics(db: PrismaClient) {
  const router = Router();
  router.get("/", async (req, res) => {
    const { businessId, role } = res.locals.member;
    res.set("Cache-Control", "no-store");
    if (!["OWNER", "MANAGER"].includes(role))
      return fail(res, 403, "FORBIDDEN");
    const now = new Date(),
      today = ist(now);
    const { date, period, margin, days } = z
      .strictObject({
        date: z.iso
          .date()
          .refine((v) => v >= "1900-01-01" && v <= today)
          .default(today),
        period: z.enum(["day", "week", "month", "year"]).default("month"),
        margin: z
          .string()
          .regex(/^(?:\d+(?:\.\d+)?|\.\d+)$/)
          .transform(Number)
          .pipe(z.number().min(0).max(100))
          .default(15),
        days: z.enum(["30", "60", "90"]).default("30"),
      })
      .parse(req.query);
    const { start, end, from, until } = periodBounds(date, period);
    if (+end > +new Date(today) + day) end.setTime(+new Date(today) + day);
    const since = new Date(+now - Number(days) * day);
    const [sales, expenses, balances, products, adjustments] =
      await db.$transaction(
        [
          db.sale.findMany({
            where: {
              businessId,
              cancelledAt: null,
              createdAt: { gte: from, lt: until },
            },
            select: {
              createdAt: true,
              items: {
                select: {
                  returned: true,
                  damaged: true,
                  productId: true,
                  name: true,
                  sku: true,
                  quantity: true,
                  unit: true,
                  discount: true,
                  tax: true,
                  amount: true,
                  cost: true,
                  product: { select: { category: { select: { name: true } } } },
                },
              },
            },
          }),
          db.expense.findMany({
            where: {
              businessId,
              status: "POSTED",
              date: { gte: start, lt: end },
            },
            select: { amount: true, date: true },
          }),
          db.sale.findMany({
            where: {
              businessId,
              cancelledAt: null,
              paid: { lt: db.sale.fields.total },
            },
            select: { paid: true, total: true, dueDate: true },
          }),
          db.product.findMany({
            where: { businessId, archivedAt: null },
            select: {
              id: true,
              name: true,
              sku: true,
              stock: true,
              purchasePrice: true,
              createdAt: true,
              unit: true,
              minimum: true,
              saleItems: {
                where: {
                  businessId,
                  sale: { createdAt: { gte: since }, cancelledAt: null },
                },
                select: {
                  quantity: true,
                  returned: true,
                  sale: { select: { createdAt: true } },
                },
              },
              purchases: {
                where: { businessId },
                select: {
                  quantity: true,
                  purchase: {
                    select: {
                      receivedAt: true,
                      supplier: { select: { leadDays: true } },
                    },
                  },
                },
              },
            },
            orderBy: { sku: "asc" },
          }),
          db.stockMovement.findMany({
            where: {
              businessId,
              createdAt: { gte: from, lt: until },
              delta: { lt: 0 },
              NOT: { reason: { startsWith: "Sale BF-" } },
            },
            select: {
              reason: true,
              delta: true,
              balance: true,
              product: {
                select: { sku: true, unit: true, purchasePrice: true },
              },
            },
          }),
        ],
        { isolationLevel: "RepeatableRead" },
      );
    const notes: Note[] = [];
    const byProduct = new Map<
      string,
      { name: string; unit: string; b: Bucket; loss: InstanceType<typeof D> }
    >();
    const byCategory = new Map<string, Bucket>();
    const series = new Map<string, Bucket>();
    const label = (s: string) =>
      period === "year" ? s.slice(0, 7) : s.slice(0, 10);
    for (let t = +start; t < +end; t += day) {
      const key = label(new Date(t).toISOString());
      if (!series.has(key)) series.set(key, bucket());
    }
    const totals = bucket();
    let loss = new D(0);
    for (const sale of sales)
      for (const item of sale.items) {
        const group = item.product.category.name;
        const category = byCategory.get(group) ?? bucket();
        const product = byProduct.get(item.productId) ?? {
          name: item.name + " · " + item.sku,
          unit: item.unit,
          b: bucket(),
          loss: new D(0),
        };
        const profit = record(
          totals,
          item,
          product.b,
          category,
          series.get(label(ist(sale.createdAt)))!,
        );
        if (profit.lt(0)) {
          loss = loss.minus(profit);
          product.loss = product.loss.minus(profit);
        }

        byProduct.set(item.productId, product);
        byCategory.set(group, category);
      }
    for (const expense of expenses) {
      totals.expenses = totals.expenses.plus(expense.amount);
      const b = series.get(label(expense.date.toISOString().slice(0, 10)))!;
      b.expenses = b.expenses.plus(expense.amount);
    }
    let credit = new D(0),
      late = new D(0);
    for (const s of balances) {
      const due = new D(s.total.toFixed()).minus(s.paid);
      credit = credit.plus(due);
      if (s.dueDate && s.dueDate < new Date(today)) late = late.plus(due);
    }
    if (late.gt(0))
      notes.push({
        reason: "Overdue credit",
        evidence:
          "₹" + late.toFixed(2) + " past due. This is a collection risk.",
        priority: "High",
        path: "/customers",
        action: "Review overdue invoices",
      });
    const ranking = Array.from(
      byProduct.values(),
      ({ name, unit, b, loss }) => {
        const result = summarize(b);
        const low =
          b.revenue.gt(0) &&
          b.revenue.minus(b.cost).times(100).lt(b.revenue.times(margin));
        const discounted =
          b.discount.gt(0) &&
          b.discount.times(5).gte(b.revenue.plus(b.discount));
        if (loss.gt(0) || low || discounted)
          notes.push({
            reason:
              name +
              " · " +
              (loss.gt(0)
                ? "Negative-margin sales"
                : low
                  ? "Low margin"
                  : "Large discounts"),
            evidence: [
              loss.gt(0)
                ? "₹" + loss.toFixed(2) + " gross loss on individual lines"
                : "",
              result.margin === null
                ? "No net revenue"
                : result.margin + "% margin",
              "₹" + result.discount + " discounts",
            ]
              .filter(Boolean)
              .join(" · "),
            priority: loss.gt(0) ? "High" : "Medium",
            action: "Review selling price and discounts",
            path: "/inventory",
          });
        return { name, unit, quantity: b.units.toFixed(), ...result };
      },
    ).sort((a, b) => new D(b.revenue).cmp(a.revenue));
    const stock = stockSignals(products, adjustments, notes, now, Number(days));
    const summary = summarize(totals);
    const categories = Array.from(byCategory, ([name, b]) => ({
      name,
      ...summarize(b),
    })).sort((a, b) => new D(b.revenue).cmp(a.revenue));
    const scores =
      totals.revenue.gt(0) && products.length
        ? {
            profitability: Math.max(
              0,
              Math.min(
                100,
                (Number(summary.operating) / Number(summary.revenue)) * 100,
              ),
            ),
            availability: (stock.healthy / products.length) * 100,
            collections: credit.eq(0)
              ? 100
              : 100 - late.div(credit).toNumber() * 100,
          }
        : null;
    send(res, {
      generatedAt: now,
      from: start.toISOString().slice(0, 10),
      through: new Date(+end - day).toISOString().slice(0, 10),
      summary,
      credit: credit.toFixed(2),
      overdue: late.toFixed(2),
      loss: loss.toFixed(2),
      ranking,
      categories,
      series: Array.from(series, ([date, b]) => ({ date, ...summarize(b) })),
      ...stock,
      scores,
      health: scores
        ? Math.round(
            (scores.profitability + scores.availability + scores.collections) /
              3,
          )
        : null,
      notes: notes.sort((a, b) => a.priority.localeCompare(b.priority)),
    });
  });
  return router;
}
