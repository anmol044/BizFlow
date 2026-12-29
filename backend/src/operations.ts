import { Router } from "express";
import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { send, fail } from "./http.js";
import { accounts } from "./accounts.js";
import { purchases } from "./purchases.js";
import { expenses } from "./expenses.js";
const name = z.string().trim().min(1).max(120);
const contact = z.strictObject({
  name,
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9]{7,15}$/)
    .nullish(),
  email: z.email().max(254).nullish(),
  address: z.string().trim().max(500).nullish(),
});
const supplier = contact.extend({
  leadDays: z.number().int().min(0).max(3650).nullish(),
});
const D = Prisma.Decimal.clone({ precision: 48 });
export function operations(db: PrismaClient) {
  const router = Router();
  router.use((_req, res, next) => {
    const { businessId, role } = res.locals.member;
    res.locals.scope = { businessId, actorId: res.locals.userId };
    res.locals.manage = ["OWNER", "MANAGER"].includes(role);
    res.set("Cache-Control", "no-store");
    next();
  });
  router.use("/expense-requests", expenses(db, true));
  router.get("/customers", async (_req, res) => {
    const { businessId } = res.locals.scope;
    send(res, {
      manage: res.locals.manage,
      rows: await db.customer.findMany({
        where: { businessId, archivedAt: null },
        orderBy: [{ name: "asc" }, { id: "asc" }],
      }),
    });
  });
  router.post("/customers", async (req, res) => {
    const { businessId } = res.locals.scope;
    const input = contact.parse(req.body);
    const record = await db.$transaction(async (tx) => {
      const c = await tx.customer.create({ data: { businessId, ...input } });
      await tx.auditLog.create({
        data: {
          ...res.locals.scope,
          action: "customer.created",
          targetId: c.id,
        },
      });
      return c;
    });
    send(res, record, 201);
  });
  router.use((_req, res, next) => {
    if (!res.locals.manage) return fail(res, 403, "FORBIDDEN");
    next();
  });
  router.patch("/customers/:id", async (req, res) => {
    const { businessId } = res.locals.scope,
      id = z.uuid().parse(req.params.id);
    send(
      res,
      await db.customer.update({
        where: { id, businessId },
        data: contact.parse(req.body),
      }),
    );
  });
  router.post("/match/:id", async (req, res) => {
    const id = z.uuid().parse(req.params.id),
      { businessId } = res.locals.scope;
    const { customerId, dueDate } = z
      .strictObject({ customerId: z.uuid(), dueDate: z.iso.date().nullable() })
      .parse(req.body);
    await db.$transaction(async (tx) => {
      await tx.customer.findFirstOrThrow({
        where: { businessId, id: customerId, archivedAt: null },
      });
      await tx.sale.update({
        where: { id, businessId, OR: [{ customerId: null }, { customerId }] },
        data: { customerId, dueDate: dueDate ? new Date(dueDate) : null },
      });
      await tx.auditLog.create({
        data: {
          ...res.locals.scope,
          action: "invoice.linked." + customerId,
          targetId: id,
        },
      });
    });
    send(res, null);
  });
  router.use(accounts(db));
  router.get("/customers/:id/ledger", async (req, res) => {
    const { businessId } = res.locals.scope,
      customerId = z.uuid().parse(req.params.id);
    await db.customer.findFirstOrThrow({
      where: { businessId, id: customerId },
    });
    const [sales, collections] = await db.$transaction(
      [
        db.sale.findMany({
          where: { businessId, customerId },
          include: { payments: true, notes: true },
          orderBy: { createdAt: "desc" },
        }),
        db.customerCollection.findMany({
          where: { businessId, customerId },
          orderBy: { createdAt: "desc" },
        }),
      ],
      { isolationLevel: "RepeatableRead" },
    );
    const today = new Date().toLocaleDateString("sv-SE", {
      timeZone: "Asia/Kolkata",
    });
    let balance = new D(0),
      overdue = new D(0);
    const entries: {
      date: Date;
      number: string;
      kind: string;
      amount: string;
    }[] = [];
    const rows = sales.map((s) => {
      const dueDate = s.dueDate?.toISOString().slice(0, 10);
      const total = new D(s.total.toFixed(2));
      let due = total;
      const add = (date: Date, kind: string, amount: Prisma.Decimal) =>
        entries.push({
          date,
          number: s.number,
          kind,
          amount: amount.toFixed(2),
        });
      add(s.createdAt, "Invoice", s.originalTotal ?? total);
      for (const n of s.notes) {
        add(n.createdAt, n.number, n.amount.negated());
        for (const [label, value] of [
          ["Refund " + n.method, n.refund],
          ["Credit restored", n.restored],
          ["Exchange", n.applied],
        ] as const)
          if (value.gt(0)) {
            add(n.createdAt, label, value);
            due = due.plus(value);
          }
      }
      for (const p of s.payments) {
        const amount = new D(p.amount.toFixed(2));
        due = due.minus(amount);
        add(
          p.createdAt,
          p.reversalOf ? "Reversal" : p.method,
          amount.negated(),
        );
      }
      if (s.cancelledAt) {
        due = due.minus(total);
        add(s.cancelledAt, "Cancelled", total.negated());
      }
      const late = Boolean(dueDate && dueDate < today && due.gt(0));
      balance = balance.plus(due);
      if (late) overdue = overdue.plus(due);
      return {
        id: s.id,
        number: s.number,
        total: total.toFixed(2),
        due: due.toFixed(2),
        dueDate,
        late,
        cancelled: !!s.cancelledAt,
      };
    });
    send(res, {
      rows,
      collections: collections.map((c) => ({
        ...c,
        amount: c.amount.toFixed(2),
        creditDelta: c.creditDelta.toFixed(2),
      })),
      storeCredit: collections
        .reduce((sum, c) => sum.plus(c.creditDelta.toString()), new D(0))
        .toFixed(2),
      entries: entries.sort((a, b) => b.date.getTime() - a.date.getTime()),
      balance: balance.toFixed(2),
      overdue: overdue.toFixed(2),
    });
  });
  router.get("/suppliers", async (_req, res) =>
    send(
      res,
      await db.supplier.findMany({
        where: { businessId: res.locals.scope.businessId, archivedAt: null },
        orderBy: { name: "asc" },
      }),
    ),
  );
  router.post("/suppliers", async (req, res) =>
    send(
      res,
      await db.supplier.create({
        data: {
          businessId: res.locals.scope.businessId,
          ...supplier.parse(req.body),
        },
      }),
      201,
    ),
  );
  router.patch("/suppliers/:id", async (req, res) =>
    send(
      res,
      await db.supplier.update({
        where: {
          businessId: res.locals.scope.businessId,
          id: z.uuid().parse(req.params.id),
        },
        data: supplier.parse(req.body),
      }),
    ),
  );
  router.use("/purchases", purchases(db));
  router.use("/expenses", expenses(db));
  return router;
}
