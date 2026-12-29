import { Router } from "express";
import { createHash } from "node:crypto";
import { z } from "zod";
import { Prisma, type PrismaClient } from "@prisma/client";
import { send, fail } from "./http.js";
import { chart, collect, dec, keys, stored, type Line } from "./ledger.js";
import { balances } from "./statements.js";
import { ist } from "./metrics.js";

const month = z
  .string()
  .regex(/^(19|20)\d{2}-(0[1-9]|1[0-2])$/)
  .refine((m) => m <= ist(new Date()).slice(0, 7));
const memo = z.string().trim().min(1).max(240);
const date = z.iso
  .date()
  .refine((d) => d >= "1900-01-01" && d <= ist(new Date()));
const amount = z
  .string()
  .regex(/^\d{1,26}(\.\d{1,2})?$/)
  .refine((v) => dec(v).gt(0));
const common = { requestId: z.uuid(), date, memo };
const input = z.discriminatedUnion("kind", [
  z.strictObject({
    ...common,
    kind: z.enum(["OPENING", "ADJUSTMENT"]),
    lines: z
      .array(
        z.strictObject({
          account: z.enum(keys),
          side: z.enum(["DEBIT", "CREDIT"]),
          amount,
        }),
      )
      .min(2)
      .max(30),
  }),
  z.strictObject({
    ...common,
    kind: z.enum(["CAPITAL", "DRAWINGS"]),
    account: z.enum(["CASH", "BANK"]),
    amount,
  }),
  z.strictObject({
    ...common,
    kind: z.literal("REVERSAL"),
    reversalOf: z.uuid(),
  }),
]);
const period = z.strictObject({
  month,
  action: z.enum(["CLOSE", "REOPEN"]),
  reason: memo,
  version: z.number().int().nonnegative(),
  digest: z.string().length(64),
});
type Tx = Prisma.TransactionClient;
const options = {
  isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
  timeout: 30000,
};
const sha = (o: unknown) =>
  createHash("sha256").update(JSON.stringify(o)).digest("hex");
async function calculate(tx: Tx, businessId: string, m: string) {
  const today = ist(new Date()),
    last = new Date(m + "-01T00:00:00Z");
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const through =
    m === today.slice(0, 7) ? today : last.toISOString().slice(0, 10);
  const {
    events,
    warnings,
    receivable,
    payable,
    advances,
    customers,
    suppliers,
    manual,
  } = await collect(tx, businessId, through);
  const report = balances(events, m);
  // Also detect non-journal inventory movements without treating unknown costs as money.
  const movements = await tx.stockMovement.findMany({
    where: {
      businessId,
      createdAt: { lte: new Date(through + "T23:59:59.999+05:30") },
    },
    select: { id: true, delta: true },
    orderBy: { id: "asc" },
  });
  customers.sort((a, b) => a.join().localeCompare(b.join()));
  suppliers.sort((a, b) => a.join().localeCompare(b.join()));
  const digest = sha([
    events,
    movements,
    customers,
    suppliers,
    warnings.slice().sort(),
  ]);
  const reconcile = (name: string, ledger: string, source: Prisma.Decimal) => {
    const diff = dec(ledger).minus(source);
    if (!diff.isZero()) warnings.push(name + " difference ₹" + diff.toFixed(2));
    return [name, ledger, source.toFixed(2), diff.toFixed(2)];
  };
  const checks = [
    reconcile("Customer dues", report.ar, receivable),
    reconcile("Supplier dues", report.ap, payable),
    reconcile("Store credit", report.advance, advances),
    reconcile("Exchange clearing", report.exchange, dec()),
  ];
  const inventory: string[][] = [];
  if (through === today) {
    const stock = await tx.product.findMany({
      where: { businessId, archivedAt: null },
      select: { sku: true, name: true, stock: true, purchasePrice: true },
      orderBy: { sku: "asc" },
    });
    let total = dec();
    for (const p of stock) {
      const value = dec(p.stock).times(p.purchasePrice).toDecimalPlaces(2);
      total = total.plus(value);
      inventory.push([
        p.sku,
        p.name,
        p.stock.toFixed(),
        p.purchasePrice.toFixed(2),
        value.toFixed(2),
      ]);
    }
    checks.push(
      reconcile("Inventory at current product costs", report.inventory, total),
    );
  } else
    warnings.push(
      "Past inventory reflects ledger entries only. Historical stock costs are incomplete.",
    );
  if (dec(report.inventory).lt(0))
    warnings.push(
      "Negative inventory balance. Check opening stock and adjustment entries.",
    );
  if (dec(report.cash).lt(0))
    warnings.push(
      "Negative cash and bank balance. Check opening balances and transfers.",
    );
  const purchases = events
    .filter((e) => e.kind === "Purchase" && e.date.startsWith(m))
    .reduce((n, e) => n.plus(e.lines[0]!.value), dec());
  const avgPayable = dec(report.accounts.find((a) => a.key === "AP")!.opening)
    .negated()
    .plus(report.ap)
    .div(2);
  report.ratios.push([
    "Payables turnover (verified purchases)",
    avgPayable.gt(0) ? purchases.div(avgPayable).toFixed(2) + "×" : "—",
  ]);
  if (!manual.some((j) => j.kind === "OPENING"))
    warnings.push(
      "No opening journal recorded. Verify starting balances before relying on totals.",
    );
  return {
    // Keep the durable source digest independent of today's product catalog.
    // The review token must also cover the current on-screen valuation.
    sourceDigest: digest,
    digest: sha([digest, through, inventory]),
    report: {
      ...report,
      through,
      manual,
      checks,
      customers,
      suppliers,
      stockRows: inventory,
      warnings,
    },
  };
}
async function latest(tx: Tx, businessId: string, m: string) {
  return tx.periodAction.findFirst({
    where: { businessId, month: m },
    orderBy: { version: "desc" },
  });
}
export function accounting(db: PrismaClient) {
  const router = Router();
  router.use((req, res, next) => {
    const { role } = res.locals.member;
    res.set("Cache-Control", "no-store");
    if (
      role !== "OWNER" &&
      !(role === "MANAGER" && ["GET", "HEAD"].includes(req.method))
    )
      return fail(res, 403, "FORBIDDEN");
    next();
  });
  router.get("/", async (req, res) => {
    const { businessId, role } = res.locals.member,
      m = month.parse(req.query.month);
    const data = await db.$transaction(
      async (tx) => {
        const action = await latest(tx, businessId, m);
        const live = await calculate(tx, businessId, m);
        const history = await tx.periodAction.findMany({
          where: { businessId },
          orderBy: { version: "desc" },
          select: {
            version: true,
            month: true,
            action: true,
            reason: true,
            createdAt: true,
            actor: { select: { name: true } },
          },
        });
        const closed = action?.action === "CLOSE";
        const snapshot = action?.snapshot as
          { stockRows?: string[][] } | null | undefined;
        // Past statements use historical book value. Only compare catalog
        // rows while this month is still reporting today's valuation.
        const inventoryChanged =
          m === ist(new Date()).slice(0, 7) &&
          snapshot?.stockRows !== undefined &&
          sha(snapshot.stockRows) !== sha(live.report.stockRows);
        return {
          owner: role === "OWNER",
          month: m,
          closed,
          history,
          version: history[0]?.version ?? 0,
          digest: live.digest,
          changed:
            closed && (action.digest !== live.sourceDigest || inventoryChanged),
          report: closed ? action.snapshot : live.report,
        };
      },
      { isolationLevel: "RepeatableRead", timeout: 30000 },
    );
    send(res, data);
  });
  router.post("/journal", async (req, res) => {
    const businessId = res.locals.member.businessId,
      actorId = res.locals.userId;
    const entry = input.parse(req.body);
    const result = await db.$transaction(async (tx) => {
      if (
        (await latest(tx, businessId, entry.date.slice(0, 7)))?.action ===
        "CLOSE"
      )
        return "PERIOD_CLOSED";
      let lines: Line[];
      if (entry.kind === "REVERSAL") {
        const original = await tx.journal.findFirstOrThrow({
          where: { businessId, id: entry.reversalOf },
        });
        if (
          original.kind === "REVERSAL" ||
          original.date > new Date(entry.date)
        )
          return "INVALID_REVERSAL";
        lines = stored
          .parse(original.lines)
          .map((l) => ({ ...l, value: dec(l.value).negated().toFixed(2) }));
      } else if ("lines" in entry) {
        if (
          new Set(entry.lines.map((l) => l.account)).size !== entry.lines.length
        )
          return "DUPLICATE_ACCOUNT";
        if (
          entry.kind === "OPENING" &&
          entry.lines.some((l) =>
            ["Income", "Expense"].includes(chart[l.account][2]),
          )
        )
          return "BALANCE_SHEET_ACCOUNTS_ONLY";
        lines = entry.lines.map((l) => ({
          account: l.account,
          value: dec(l.amount)
            .times(l.side === "DEBIT" ? 1 : -1)
            .toFixed(2),
        }));
      } else {
        const value = dec(entry.amount).times(
          entry.kind === "CAPITAL" ? 1 : -1,
        );
        lines = [
          { account: entry.account, value: value.toFixed(2) },
          { account: entry.kind, value: value.negated().toFixed(2) },
        ];
      }
      if (!lines.reduce((n, l) => n.plus(l.value), dec()).isZero())
        return "UNBALANCED_JOURNAL";
      const saved = await tx.journal.create({
        data: {
          businessId,
          actorId,
          date: new Date(entry.date),
          memo: entry.memo,
          requestId: entry.requestId,
          kind: entry.kind,
          lines,
          reversalOf: entry.kind === "REVERSAL" ? entry.reversalOf : null,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId,
          businessId,
          targetId: saved.id,
          action: "journal." + entry.kind.toLowerCase(),
        },
      });
      return saved;
    }, options);
    if (typeof result === "string") return fail(res, 409, result);
    send(res, result, 201);
  });
  router.post("/period", async (req, res) => {
    const { businessId } = res.locals.member,
      actorId = res.locals.userId;
    const p = period.parse(req.body);
    const result = await db.$transaction(async (tx) => {
      const previous = await latest(tx, businessId, p.month);
      const last = await tx.periodAction.aggregate({
        where: { businessId },
        _max: { version: true },
      });
      if (
        (last._max.version ?? 0) !== p.version ||
        (previous?.action === "CLOSE") === (p.action === "CLOSE")
      )
        return false;
      const live = await calculate(tx, businessId, p.month);
      if (p.digest !== live.digest) return false;
      const record = await tx.periodAction.create({
        data: {
          businessId,
          actorId,
          action: p.action,
          reason: p.reason,
          month: p.month,
          digest: live.sourceDigest,
          version: p.version + 1,
          snapshot: p.action === "CLOSE" ? live.report : Prisma.DbNull,
        },
        select: { id: true },
      });
      await tx.auditLog.create({
        data: {
          businessId,
          actorId,
          action: "period." + p.action.toLowerCase(),
          targetId: record.id,
        },
      });
      return true;
    }, options);
    if (!result) return fail(res, 409, "REFRESH_AND_REVIEW_PERIOD");
    send(res, null);
  });
  router.use(
    (
      err: unknown,
      _req: import("express").Request,
      res: import("express").Response,
      next: import("express").NextFunction,
    ) => {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2034"
      )
        return fail(res, 409, "REFRESH_AND_REVIEW_PERIOD");
      next(err);
    },
  );
  return router;
}
