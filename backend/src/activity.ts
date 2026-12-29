import { Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { send } from "./http.js";
const day = 86400000;
const indiaDay = (date: Date) =>
  date.toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" });
export function activity(db: PrismaClient) {
  const router = Router();
  router.get("/", async (req, res) => {
    const { businessId } = res.locals.member;
    const { days } = z
      .strictObject({ days: z.enum(["30", "60", "90"]).default("30") })
      .parse(req.query);
    const now = new Date(),
      cutoff = new Date(now.getTime() - Number(days) * day);
    const today = indiaDay(now);
    const midnight = new Date(today + "T00:00:00+05:30");
    const dates = Array.from({ length: 7 }, (_, i) =>
      indiaDay(new Date(midnight.getTime() - (6 - i) * day)),
    );
    const [products, recent, outstanding, overdue] = await db.$transaction(
      [
        db.product.findMany({
          where: { businessId, archivedAt: null },
          select: {
            id: true,
            name: true,
            sku: true,
            stock: true,
            unit: true,
            minimum: true,
            createdAt: true,
            category: { select: { name: true } },
            saleItems: {
              where: {
                businessId,
                returned: { lt: db.saleItem.fields.quantity },
                sale: { cancelledAt: null, createdAt: { gte: cutoff } },
              },
              select: { id: true },
              take: 1,
            },
          },
          orderBy: [{ name: "asc" }, { id: "asc" }],
        }),
        db.sale.findMany({
          where: {
            businessId,
            createdAt: { gte: new Date(midnight.getTime() - 6 * day) },
          },
          select: { createdAt: true, cancelledAt: true },
        }),
        db.sale.count({
          where: {
            businessId,
            cancelledAt: null,
            paid: { lt: db.sale.fields.total },
          },
        }),
        db.sale.count({
          where: {
            businessId,
            cancelledAt: null,
            paid: { lt: db.sale.fields.total },
            dueDate: { lt: new Date(today) },
          },
        }),
      ],
      { isolationLevel: "RepeatableRead" },
    );
    const trend = dates.map((date) => ({ date, issued: 0, cancelled: 0 }));
    for (const sale of recent) {
      const bucket = trend.find((d) => d.date === indiaDay(sale.createdAt));
      if (bucket) bucket[sale.cancelledAt ? "cancelled" : "issued"]++;
    }
    let low = 0,
      out = 0;
    const categories = new Map<string, number>();
    const notes: {
      id: string;
      reason: string;
      evidence: string;
      priority: "High" | "Medium";
      action: string;
      path: string;
    }[] = [];
    for (const p of products) {
      const name = p.category.name;
      categories.set(name, (categories.get(name) ?? 0) + 1);
      const label = p.name + " · " + p.sku;
      const available = p.stock.toFixed() + " " + p.unit;
      const idle =
        p.createdAt <= cutoff && !p.saleItems.length && p.stock.gt(0);
      if (p.stock.isZero()) out++;
      else if (p.stock.lte(p.minimum)) low++;
      if (idle)
        notes.push({
          id: p.id,
          reason: label + " has no sales in " + days + " days",
          evidence: available + " on hand. This stock may tie up capital.",
          priority: "Medium",
          action: "Review demand before ordering more",
          path: "/inventory",
        });
      else if (p.stock.lte(p.minimum))
        notes.push({
          id: p.id,
          reason:
            label +
            (p.stock.isZero() ? " is out of stock" : " is at or below minimum"),
          evidence:
            available +
            " available · minimum " +
            p.minimum.toFixed() +
            " " +
            p.unit,
          priority: p.stock.isZero() ? "High" : "Medium",
          action: "Check stock and planned deliveries",
          path: "/inventory",
        });
    }
    if (overdue)
      notes.unshift({
        id: "credit",
        reason: "Overdue collections",
        evidence:
          overdue +
          " unpaid invoice(s) past their due date. Collection is still possible.",
        priority: "High",
        action: "Follow up with customers",
        path: "/customers",
      });
    notes.sort((a, b) => a.priority.localeCompare(b.priority));
    res.set("Cache-Control", "no-store");
    send(res, {
      financialAccess: ["OWNER", "MANAGER"].includes(res.locals.member.role),
      generatedAt: now,
      days: Number(days),
      trend,
      outstanding,
      overdue,
      stock: {
        total: products.length,
        low,
        out,
        healthy: products.length - low - out,
      },
      categories: Array.from(categories, ([name, count]) => ({
        name,
        count,
      })).sort((a, b) => b.count - a.count),
      notes,
    });
  });
  return router;
}
