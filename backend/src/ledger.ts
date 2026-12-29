import { Prisma } from "@prisma/client";
import { D, ist, lineCost } from "./metrics.js";
import { z } from "zod";

export const chart = {
  CASH: ["1000", "Cash", "Asset"],
  BANK: ["1010", "Bank and digital", "Asset"],
  AR: ["1100", "Customer receivables", "Asset"],
  STOCK: ["1200", "Inventory", "Asset"],
  EXCHANGE: ["1250", "Exchange clearing", "Asset"],
  FIXED: ["1500", "Fixed assets", "Asset"],
  AP: ["2000", "Supplier payables", "Liability"],
  ADVANCE: ["2100", "Customer advances", "Liability"],
  TAX: ["2200", "Sales tax payable", "Liability"],
  LOAN: ["2500", "Borrowings", "Liability"],
  CAPITAL: ["3000", "Owner capital", "Equity"],
  DRAWINGS: ["3100", "Drawings", "Equity"],
  RETAINED: ["3200", "Opening retained earnings", "Equity"],
  SALES: ["4000", "Net sales", "Income"],
  OTHER: ["4100", "Other income", "Income"],
  COGS: ["5000", "Cost of goods sold", "Expense"],
  EXPENSE: ["5100", "Operating expenses", "Expense"],
  DAMAGE: ["5200", "Damaged returns", "Expense"],
  ADJUST: ["5300", "Stock adjustment expense", "Expense"],
  INTEREST: ["5400", "Interest expense", "Expense"],
} as const;
export type Account = keyof typeof chart;
export const keys = Object.keys(chart) as Account[];
export type Line = { account: Account; value: string };
export type Event = {
  id: string;
  date: string;
  kind: string;
  memo: string;
  lines: Line[];
  reversedKind?: string;
};
type Decimal = Prisma.Decimal;
type Pair = [Account, Decimal];
export const dec = (v: string | Decimal | number = 0) => new D(v.toString());
const tender = (method: string): Account =>
  method === "CASH"
    ? "CASH"
    : method === "STORE_CREDIT"
      ? "ADVANCE"
      : method === "EXCHANGE"
        ? "EXCHANGE"
        : "BANK";
const day = (d: Date) => d.toISOString().slice(0, 10);
const returns = z.array(
  z.object({
    productId: z.string(),
    good: z.string(),
    damaged: z.string(),
    tax: z.string(),
  }),
);
export const stored = z.array(
  z.object({ account: z.enum(keys), value: z.string() }),
);
export async function collect(
  tx: Prisma.TransactionClient,
  businessId: string,
  through: string,
  drawer?: { methods: Map<string, string> },
) {
  const end = new Date(through + "T23:59:59.999+05:30");
  // The drawer consumes only the selected day's tenders. Include older
  // invoices with payments or refunds today and retain their return history.
  const methods = drawer?.methods;
  const range = drawer
    ? { gte: new Date(through + "T00:00:00+05:30"), lte: end }
    : { lte: end };
  const calendarDate = new Date(through);
  const events: Event[] = [],
    warnings: string[] = [];
  const customers: string[][] = [],
    suppliers: string[][] = [];
  let receivable = dec(),
    payable = dec(),
    advances = dec();
  function add(
    id: string,
    date: string,
    kind: string,
    memo: string,
    ...pairs: Pair[]
  ) {
    if (date > through) return;
    const lines = pairs
      .filter(([, v]) => !v.isZero())
      .map(([account, v]) => ({ account, value: v.toFixed(2) }));
    if (lines.length) events.push({ id, date, kind, memo, lines });
  }
  const sales = await tx.sale.findMany({
    where: {
      businessId,
      createdAt: { lte: end },
      ...(drawer
        ? {
            OR: [
              { payments: { some: { createdAt: range } } },
              { notes: { some: { createdAt: range } } },
            ],
          }
        : {}),
    },
    include: {
      items: { orderBy: { productId: "asc" } },
      payments: { where: { createdAt: { lte: end } } },
      notes: {
        where: { createdAt: { lte: end } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      },
    },
  });
  for (const s of sales) {
    const total = dec(s.originalTotal ?? s.total);
    const tax = s.items.reduce((a, i) => a.plus(i.tax), dec());
    const cost = s.items.reduce(
      (a, i) => a.plus(lineCost(i.cost, i.quantity)),
      dec(),
    );
    const sale: Pair[] = [
      ["AR", total],
      ["SALES", tax.minus(total)],
      ["TAX", tax.negated()],
      ["COGS", cost],
      ["STOCK", cost.negated()],
    ];
    add(s.id, ist(s.createdAt), "Sale", s.number, ...sale);
    let due = total;
    if (s.cancelledAt && s.cancelledAt <= end) {
      add(
        "cancel-" + s.id,
        ist(s.cancelledAt),
        "Cancellation",
        s.number,
        ...sale.map(([k, v]): Pair => [k, v.negated()]),
      );
      due = dec();
    }
    for (const p of s.payments) {
      methods?.set(p.id, p.method);
      const amount = dec(p.amount);
      add(
        p.id,
        ist(p.createdAt),
        p.reversalOf ? "Payment reversal" : "Payment",
        s.number + " · " + p.method,
        [tender(p.method), amount],
        ["AR", amount.negated()],
      );
      due = due.minus(amount);
    }
    const quantities = new Map<string, { all: Decimal; good: Decimal }>();
    for (const n of s.notes) {
      methods?.set(n.id, n.method);
      let taxCredit = dec(),
        costCredit = dec(),
        restock = dec();
      for (const row of returns.parse(n.lines)) {
        const item = s.items.find((i) => i.productId === row.productId);
        if (!item) throw Error("Missing return source");
        const prior = quantities.get(item.productId) ?? {
          all: dec(),
          good: dec(),
        };
        const all = prior.all.plus(row.good).plus(row.damaged),
          good = prior.good.plus(row.good);
        const value = (q: Decimal) => lineCost(item.cost, q);
        costCredit = costCredit.plus(value(all).minus(value(prior.all)));
        restock = restock.plus(value(good).minus(value(prior.good)));
        taxCredit = taxCredit.plus(row.tax);
        quantities.set(item.productId, { all, good });
      }
      add(
        n.id,
        ist(n.createdAt),
        "Credit note",
        n.number,
        ["SALES", dec(n.amount).minus(taxCredit)],
        ["TAX", taxCredit],
        ["AR", dec(n.reduced).negated()],
        ["ADVANCE", dec(n.restored).negated()],
        ["EXCHANGE", dec(n.applied).negated()],
        [tender(n.method), dec(n.refund).negated()],
        ["COGS", costCredit.negated()],
        ["STOCK", restock],
        ["DAMAGE", costCredit.minus(restock)],
      );
      due = due.minus(n.reduced);
    }
    if (!due.isZero())
      customers.push([
        s.number,
        s.customer || "Unlinked",
        s.dueDate ? day(s.dueDate) : "—",
        due.toFixed(2),
      ]);
    receivable = receivable.plus(due);
  }
  for (const c of await tx.customerCollection.findMany({
    where: { businessId, createdAt: range },
  })) {
    methods?.set(c.id, c.method);
    const delta = dec(c.creditDelta);
    advances = advances.plus(delta);
    // Allocations, store credit use and restoration already appear on invoice events.
    if (delta.gt(0) && c.method !== "RESTORE")
      add(
        c.id,
        ist(c.createdAt),
        "Advance",
        c.method,
        [tender(c.method), delta],
        ["ADVANCE", delta.negated()],
      );
  }
  const purchases = await tx.purchase.findMany({
    where: {
      businessId,
      receivedAt: { lte: end },
      ...(drawer
        ? {
            OR: [
              { payableTotal: null },
              { payments: { some: { createdAt: range } } },
            ],
          }
        : {}),
    },
    include: {
      supplier: { select: { name: true } },
      payments: { where: { createdAt: { lte: end } } },
    },
  });
  for (const p of purchases) {
    if (!p.receivedAt) continue;
    if (!p.payableTotal) {
      warnings.push(
        "Unverified purchase " +
          p.reference +
          " excluded from inventory and payables.",
      );
      continue;
    }
    const total = dec(p.payableTotal);
    let due = total;
    add(
      p.id,
      ist(p.receivedAt),
      "Purchase",
      p.reference,
      ["STOCK", total],
      ["AP", total.negated()],
    );
    for (const payment of p.payments) {
      methods?.set(payment.id, "SPLIT:" + payment.upi.toString());
      const digital = dec(payment.card).plus(payment.upi),
        cash = dec(payment.cash);
      add(
        payment.id,
        ist(payment.createdAt),
        "Supplier payment",
        p.reference,
        ["AP", digital.plus(cash)],
        ["CASH", cash.negated()],
        ["BANK", digital.negated()],
      );
      due = due.minus(digital).minus(cash);
    }
    if (!due.isZero())
      suppliers.push([
        p.invoice ?? p.reference,
        p.supplier.name,
        p.dueDate ? day(p.dueDate) : "—",
        due.toFixed(2),
      ]);
    payable = payable.plus(due);
  }
  for (const e of await tx.expense.findMany({
    where: {
      businessId,
      date: { lte: calendarDate },
      ...(drawer ? { OR: [{ date: calendarDate }, { voidedAt: range }] } : {}),
      status: { in: ["POSTED", "VOID"] },
    },
    select: {
      id: true,
      date: true,
      method: true,
      amount: true,
      description: true,
      voidedAt: true,
    },
  })) {
    methods?.set(e.id, e.method);
    methods?.set("void-" + e.id, e.method);
    const value = dec(e.amount);
    add(
      e.id,
      day(e.date),
      "Expense",
      e.description,
      ["EXPENSE", value],
      [tender(e.method), value.negated()],
    );
    if (e.voidedAt)
      add(
        "void-" + e.id,
        ist(e.voidedAt) < day(e.date) ? day(e.date) : ist(e.voidedAt),
        "Expense void",
        e.description,
        [tender(e.method), value],
        ["EXPENSE", value.negated()],
      );
  }
  const manual = await tx.journal.findMany({
    where: { businessId, date: drawer ? calendarDate : { lte: calendarDate } },
    orderBy: { createdAt: "desc" },
    include: {
      actor: { select: { name: true } },
      original: { select: { kind: true } },
    },
  });
  for (const j of manual)
    events.push({
      id: j.id,
      date: day(j.date),
      memo: j.memo,
      kind: j.kind,
      reversedKind: j.original?.kind,
      lines: stored.parse(j.lines),
    });
  events.sort(
    (a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id),
  );
  return {
    events,
    warnings,
    customers,
    suppliers,
    receivable,
    payable,
    advances,
    manual: manual.map((j) => ({
      id: j.id,
      date: day(j.date),
      kind: j.kind,
      memo: j.memo,
      actor: j.actor.name,
      reversalOf: j.reversalOf,
      createdAt: j.createdAt.toISOString(),
    })),
  };
}
