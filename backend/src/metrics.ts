import { Prisma } from "@prisma/client";
export const D = Prisma.Decimal.clone({
  precision: 48,
  rounding: Prisma.Decimal.ROUND_HALF_UP,
});
type Amount = Prisma.Decimal;
export const day = 86400000;
export const ist = (date: Date) =>
  new Date(date.getTime() + 19800000).toISOString().slice(0, 10);
export function periodBounds(
  anchor: string,
  period: "day" | "week" | "month" | "year",
) {
  const start = new Date(anchor);
  if (period === "week")
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  if (period === "month" || period === "year") start.setUTCDate(1);
  if (period === "year") start.setUTCMonth(0);
  const end = new Date(start);
  if (period === "year") end.setUTCFullYear(end.getUTCFullYear() + 1);
  else if (period === "month") end.setUTCMonth(end.getUTCMonth() + 1);
  else end.setUTCDate(end.getUTCDate() + (period === "week" ? 7 : 1));
  return {
    start,
    end,
    from: new Date(+start - 19800000),
    until: new Date(+end - 19800000),
  };
}
export function forecast(
  stock: Amount,
  sold: Amount,
  age: number,
  lead: number | null,
  minimum: Amount,
  pending: Amount,
) {
  const observed = Math.max(0, Math.min(30, Math.floor(age)));
  const daily =
    observed >= 7 ? new D(sold.toFixed()).div(Math.min(30, age)) : null;
  const demand = daily?.gt(0) ? daily : null;
  const remaining = demand ? new D(stock.toFixed()).div(demand) : null;
  const point =
    demand && lead !== null ? demand.times(lead).plus(minimum) : null;
  const reorder = point !== null && stock.lte(point);
  return {
    observed,
    daily: daily?.toFixed(5) ?? null,
    remaining: remaining?.toFixed(1) ?? null,
    point: point?.toDecimalPlaces(3, D.ROUND_CEIL).toFixed(3) ?? null,
    lead,
    pending: pending.toFixed(),
    reorder,
    covered:
      reorder &&
      pending.gt(0) &&
      new D(stock.toFixed()).plus(pending).gte(point!),
  };
}
// Cumulative rounding makes a sequence of partial returns reconcile to the invoice.
export function returnedAmounts(
  line: { quantity: Amount; amount: Amount; tax: Amount; discount: Amount },
  qty: Amount,
) {
  const prorate = (v: Amount) =>
    new D(v.toFixed()).times(qty).div(line.quantity).toDecimalPlaces(2);
  const amount = prorate(line.amount);
  const tax = line.amount.isZero()
    ? new D(0)
    : amount.times(line.tax).div(line.amount).toDecimalPlaces(2);
  return { amount, tax, discount: prorate(line.discount) };
}
export function lineCost(cost: Amount, quantity: Amount) {
  return new D(cost.toString()).times(quantity).toDecimalPlaces(2);
}
export function bucket() {
  return {
    revenue: new D(0),
    cost: new D(0),
    discount: new D(0),
    expenses: new D(0),
    units: new D(0),
  };
}
export type Bucket = ReturnType<typeof bucket>;
export function record(
  b: Bucket,
  line: {
    returned?: Amount;
    damaged?: Amount;
    amount: Amount;
    tax: Amount;
    quantity: Amount;
    cost: Amount;
    discount: Amount;
  },
  ...groups: Bucket[]
) {
  // A line contributes the same rounded amounts to every reporting dimension.
  const credit =
    line.returned && !line.returned.isZero()
      ? returnedAmounts(line, line.returned)
      : { amount: 0, tax: 0, discount: 0 };
  const net = new D(line.amount.toString())
    .minus(credit.amount)
    .minus(line.tax)
    .plus(credit.tax);
  const sold = new D(line.quantity.toString()).minus(line.returned ?? 0);
  // Reverse the rounded cumulative restock, retaining the cost of damaged goods.
  const original = lineCost(line.cost, line.quantity);
  const cost =
    line.returned && !line.returned.isZero()
      ? original.minus(
          lineCost(
            line.cost,
            new D(line.returned.toString()).minus(line.damaged ?? 0),
          ),
        )
      : original;
  for (const target of [b, ...groups]) {
    target.revenue = target.revenue.plus(net);
    target.cost = target.cost.plus(cost);
    target.discount = target.discount
      .plus(line.discount)
      .minus(credit.discount);
    target.units = target.units.plus(sold);
  }
  return net.minus(cost);
}
export function summarize(b: Bucket) {
  const gross = b.revenue.minus(b.cost);
  return {
    revenue: b.revenue.toFixed(2),
    cost: b.cost.toFixed(2),
    gross: gross.toFixed(2),
    expenses: b.expenses.toFixed(2),
    operating: gross.minus(b.expenses).toFixed(2),
    discount: b.discount.toFixed(2),
    margin: b.revenue.isZero()
      ? null
      : gross.times(100).div(b.revenue).toFixed(2),
  };
}
