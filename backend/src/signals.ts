import type { Prisma } from "@prisma/client";
import { D, day, forecast } from "./metrics.js";
type Amount = Prisma.Decimal;
export type Note = {
  reason: string;
  evidence: string;
  priority: "Medium" | "High";
  action: string;
  path: string;
};
type Stock = {
  name: string;
  sku: string;
  stock: Amount;
  minimum: Amount;
  purchasePrice: Amount;
  unit: string;
  createdAt: Date;
  saleItems: {
    returned?: Amount;
    quantity: Amount;
    sale: { createdAt: Date };
  }[];
  purchases: {
    quantity: Amount;
    purchase: {
      receivedAt: Date | null;
      supplier: { leadDays: number | null };
    };
  }[];
};
type Adjustment = {
  reason: string;
  delta: Amount;
  balance: Amount;
  product: { sku: string; unit: string; purchasePrice: Amount };
};
export function stockSignals(
  products: Stock[],
  adjustments: Adjustment[],
  notes: Note[],
  now: Date,
  days: number,
) {
  let healthy = 0,
    valuation = new D(0),
    tied = new D(0),
    damage = new D(0);
  const forecasts = products.map((p) => {
    const age = (+now - +p.createdAt) / day;
    const name = p.name + " · " + p.sku;
    const value = new D(p.stock.toFixed())
      .times(p.purchasePrice)
      .toDecimalPlaces(2);
    valuation = valuation.plus(value);
    if (p.stock.gt(p.minimum)) healthy++;
    const sold = p.saleItems.reduce(
      (sum, item) =>
        +item.sale.createdAt >= +now - 30 * day
          ? sum.plus(item.quantity).minus(item.returned ?? 0)
          : sum,
      new D(0),
    );
    let latest: Date | null = null,
      lead: number | null = null,
      pending = new D(0);
    for (const { purchase, quantity } of p.purchases) {
      if (!purchase.receivedAt) pending = pending.plus(quantity);
      else if (!latest || purchase.receivedAt > latest) {
        latest = purchase.receivedAt;
        lead = purchase.supplier.leadDays;
      }
    }
    const estimate = forecast(p.stock, sold, age, lead, p.minimum, pending);
    const idle =
      age >= days &&
      p.stock.gt(0) &&
      !p.saleItems.some((i) => i.quantity.gt(i.returned ?? 0));
    const slow =
      estimate.remaining !== null && new D(estimate.remaining).gte(days);
    if (idle || slow) {
      tied = tied.plus(value);
      notes.push({
        reason: name + (idle ? " · Inactive stock" : " · Slow movement"),
        evidence:
          (idle
            ? "No active sales in " + days + " days"
            : estimate.remaining + " estimated days of stock") +
          " · ₹" +
          value.toFixed(2) +
          " tied up, not a realized loss.",
        priority: "Medium",
        action: "Review demand before buying more",
        path: "/inventory",
      });
    }
    if (estimate.reorder)
      notes.push({
        reason: name + " · Reorder threshold reached",
        evidence:
          p.stock.toFixed() +
          " " +
          p.unit +
          " on hand · " +
          estimate.point +
          " reorder point · " +
          estimate.pending +
          " pending · " +
          estimate.remaining +
          " estimated days left",
        priority: estimate.covered ? "Medium" : "High",
        action: estimate.covered
          ? "Confirm outstanding delivery dates"
          : "Review pending orders and replenish",
        path: "/purchases",
      });
    else if (!idle && p.stock.lte(p.minimum))
      notes.push({
        reason: name + " · Stock at or below minimum",
        evidence:
          p.stock.toFixed() +
          " " +
          p.unit +
          " available · minimum " +
          p.minimum.toFixed() +
          " · " +
          pending.toFixed() +
          " on order",
        priority: p.stock.isZero() ? "High" : "Medium",
        action: "Check deliveries and supplier lead times",
        path: "/purchases",
      });
    return {
      name,
      stock: p.stock.toFixed(),
      unit: p.unit,
      value: value.toFixed(2),
      sold: sold.toFixed(),
      idle,
      slow,
      ...estimate,
    };
  });
  for (const m of adjustments) {
    const removed = new D(m.delta.toFixed()).abs();
    const damaged = /damag|expir|breakage|spoil/i.test(m.reason);
    const unusual = removed
      .times(4)
      .gte(new D(m.balance.toFixed()).plus(removed));
    if (!damaged && !unusual) continue;
    const estimate = removed.times(m.product.purchasePrice).toDecimalPlaces(2);
    if (damaged) damage = damage.plus(estimate);
    notes.push({
      reason:
        m.product.sku +
        (damaged
          ? " · Damage or expiry mentioned"
          : " · Large stock reduction"),
      evidence:
        removed.toFixed() +
        " " +
        m.product.unit +
        " removed · ₹" +
        estimate.toFixed(2) +
        " estimated at current cost · " +
        m.reason,
      priority: "Medium",
      action: "Verify adjustment in stock history",
      path: "/inventory",
    });
  }
  return {
    healthy,
    valuation: valuation.toFixed(2),
    tied: tied.toFixed(2),
    damage: damage.toFixed(2),
    forecasts,
  };
}
