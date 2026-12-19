import { Router, type RequestHandler } from "express";
import { Prisma, type PrismaClient, type Role } from "@prisma/client";
import { z } from "zod";
import { fail, send } from "./http.js";
import {
  mapExpenseCategoryToAccountCode,
  mapPaymentMethodToAccountCode,
  postJournalEntry,
  reverseJournalEntry,
} from "./accounting.js";

const ZERO = new Prisma.Decimal(0);
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function toDecimalString(v: string | number): string | null {
  const s =
    typeof v === "number" ? (Number.isFinite(v) ? String(v) : "") : v.trim();
  return /^-?\d+(\.\d+)?$/.test(s) ? s : null;
}

const amountPositive = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const s = toDecimalString(v);
  if (s === null) {
    ctx.addIssue({ code: "custom", message: "Invalid amount" });
    return z.NEVER;
  }
  const frac = s.split(".")[1];
  if (frac && frac.length > 2) {
    ctx.addIssue({ code: "custom", message: "Max 2 decimal places" });
    return z.NEVER;
  }
  const d = new Prisma.Decimal(s);
  if (!d.greaterThan(0) || d.greaterThan(9999999999)) {
    ctx.addIssue({ code: "custom", message: "Amount must be positive" });
    return z.NEVER;
  }
  return d;
});

const categorySchema = z.enum([
  "TEA_SNACKS",
  "UTILITIES",
  "DELIVERY",
  "SUPPLIES",
  "MAINTENANCE",
  "STAFF_ADVANCE",
  "OTHER",
]);

const methodSchema = z.enum(["CASH", "UPI", "DEBIT_CARD", "CREDIT_CARD"]);

const listQuerySchema = z.strictObject({
  from: z.string().trim().max(40).optional(),
  to: z.string().trim().max(40).optional(),
  category: categorySchema.optional(),
  includeVoided: z.enum(["true", "false"]).optional(),
});

const createExpenseSchema = z.strictObject({
  clientRequestId: z.string().trim().min(8).max(120).optional(),
  amount: amountPositive,
  category: categorySchema,
  paymentMethod: methodSchema.default("CASH"),
  note: z
    .string()
    .trim()
    .max(500)
    .transform((s) => (s === "" ? null : s))
    .nullable()
    .optional(),
  incurredAt: z
    .string()
    .trim()
    .transform((s, ctx) => {
      if (!s) return undefined;
      const d = new Date(s);
      if (Number.isNaN(d.getTime())) {
        ctx.addIssue({ code: "custom", message: "Invalid date" });
        return z.NEVER;
      }
      return d;
    })
    .optional(),
});

const voidExpenseSchema = z.strictObject({
  reason: z.string().trim().min(1).max(500),
});

function istDayStart(date = new Date()): Date {
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  const utcStart = Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate(),
  );
  return new Date(utcStart - IST_OFFSET_MS);
}

function parseDateBound(raw: string, endOfDay: boolean): Date | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [y, m, d] = raw.split("-").map(Number);
    const utc = Date.UTC(y, m - 1, d) - IST_OFFSET_MS;
    return new Date(endOfDay ? utc + 86400000 : utc);
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

const expenseInclude = {
  createdBy: { select: { id: true, name: true, loginId: true } },
  voidedBy: { select: { id: true, name: true, loginId: true } },
};

type ExpenseRow = Prisma.ExpenseGetPayload<{ include: typeof expenseInclude }>;

function formatExpense(e: ExpenseRow, idempotent = false) {
  return {
    idempotent,
    id: e.id,
    businessId: e.businessId,
    amount: e.amount.toFixed(2),
    category: e.category,
    paymentMethod: e.paymentMethod,
    note: e.note,
    incurredAt: e.incurredAt,
    isVoided: e.isVoided,
    voidReason: e.voidReason,
    voidedAt: e.voidedAt,
    createdBy: e.createdBy,
    voidedBy: e.voidedBy,
    createdAt: e.createdAt,
  };
}

export function attachExpenseRoutes(
  router: Router,
  db: PrismaClient,
  manager: RequestHandler,
) {
  router.get("/:id/expenses", async (req, res) => {
    const query = listQuerySchema.parse(req.query);
    const businessId = res.locals.member.businessId as string;
    const role = res.locals.member.role as Role;

    const where: Prisma.ExpenseWhereInput = { businessId };
    if (query.category) where.category = query.category;

    if (role === "EMPLOYEE") {
      // Staff can only view the current business day (IST).
      const start = istDayStart();
      const end = new Date(start.getTime() + 86400000);
      where.incurredAt = { gte: start, lt: end };
    } else if (query.from || query.to) {
      const range: Prisma.DateTimeFilter = {};
      if (query.from) {
        const d = parseDateBound(query.from, false);
        if (!d) return fail(res, 400, "INVALID_INPUT", "Invalid start date.");
        range.gte = d;
      }
      if (query.to) {
        const d = parseDateBound(query.to, true);
        if (!d) return fail(res, 400, "INVALID_INPUT", "Invalid end date.");
        range.lt = /^\d{4}-\d{2}-\d{2}$/.test(query.to) ? d : undefined;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(query.to)) range.lte = d;
      }
      where.incurredAt = range;
    }

    const allMatching = await db.expense.findMany({
      where,
      include: expenseInclude,
      orderBy: [{ incurredAt: "desc" }, { createdAt: "desc" }],
      take: 200,
    });

    let totalAmount = ZERO;
    let cashTotal = ZERO;
    let digitalTotal = ZERO;
    let count = 0;

    for (const row of allMatching) {
      if (row.isVoided) continue;
      count++;
      totalAmount = totalAmount.plus(row.amount);
      if (row.paymentMethod === "CASH") {
        cashTotal = cashTotal.plus(row.amount);
      } else {
        digitalTotal = digitalTotal.plus(row.amount);
      }
    }

    const includeVoided = query.includeVoided === "true";
    const expenses = includeVoided
      ? allMatching
      : allMatching.filter((r) => !r.isVoided);

    send(res, {
      expenses: expenses.map((e) => formatExpense(e)),
      summary: {
        totalAmount: totalAmount.toFixed(2),
        cashTotal: cashTotal.toFixed(2),
        digitalTotal: digitalTotal.toFixed(2),
        count,
      },
    });
  });

  router.post("/:id/expenses", async (req, res) => {
    const input = createExpenseSchema.parse(req.body);
    const businessId = res.locals.member.businessId as string;
    const actorId = res.locals.userId as string;
    const role = res.locals.member.role as Role;

    const incurredAt =
      role === "EMPLOYEE" ? new Date() : (input.incurredAt ?? new Date());

    if (input.clientRequestId) {
      const existing = await db.expense.findUnique({
        where: {
          businessId_clientRequestId: {
            businessId,
            clientRequestId: input.clientRequestId,
          },
        },
        include: expenseInclude,
      });
      if (existing) {
        return send(res, formatExpense(existing, true), 200);
      }
    }

    try {
      const created = await db.$transaction(async (tx) => {
        const expense = await tx.expense.create({
          data: {
            businessId,
            clientRequestId: input.clientRequestId ?? null,
            amount: input.amount,
            category: input.category,
            paymentMethod: input.paymentMethod,
            note: input.note ?? null,
            incurredAt,
            createdByUserId: actorId,
          },
          include: expenseInclude,
        });
        await tx.auditLog.create({
          data: {
            businessId,
            actorId,
            targetId: expense.id,
            action: "expense.created",
          },
        });
        await postJournalEntry(tx, {
          businessId,
          entryDate: incurredAt,
          sourceType: "EXPENSE",
          sourceId: expense.id,
          description: expense.note
            ? `Expense: ${expense.note}`
            : `Expense: ${expense.category}`,
          createdByUserId: actorId,
          lines: [
            {
              accountCode: mapExpenseCategoryToAccountCode(expense.category),
              debit: expense.amount,
            },
            {
              accountCode: mapPaymentMethodToAccountCode(expense.paymentMethod),
              credit: expense.amount,
            },
          ],
        });
        return expense;
      });
      send(res, formatExpense(created), 201);
    } catch (err) {
      if (
        input.clientRequestId &&
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        const existing = await db.expense.findUnique({
          where: {
            businessId_clientRequestId: {
              businessId,
              clientRequestId: input.clientRequestId,
            },
          },
          include: expenseInclude,
        });
        if (existing) return send(res, formatExpense(existing, true), 200);
      }
      throw err;
    }
  });

  router.post("/:id/expenses/:expenseId/void", manager, async (req, res) => {
    const expenseId = z.uuid().parse(req.params.expenseId);
    const { reason } = voidExpenseSchema.parse(req.body);
    const businessId = res.locals.member.businessId as string;
    const actorId = res.locals.userId as string;

    const result = await db.$transaction(async (tx) => {
      const existing = await tx.expense.findFirst({
        where: { id: expenseId, businessId },
      });
      if (!existing) return { error: { status: 404, code: "NOT_FOUND" } };
      if (existing.isVoided) {
        return {
          error: {
            status: 409,
            code: "ALREADY_VOIDED",
            message: "This expense is already voided.",
          },
        };
      }
      const expense = await tx.expense.update({
        where: { id: expenseId },
        data: {
          isVoided: true,
          voidReason: reason,
          voidedByUserId: actorId,
          voidedAt: new Date(),
        },
        include: expenseInclude,
      });
      await tx.auditLog.create({
        data: {
          businessId,
          actorId,
          targetId: expenseId,
          action: "expense.voided",
        },
      });
      const origJournal = await tx.journalEntry.findFirst({
        where: { businessId, sourceType: "EXPENSE", sourceId: expenseId },
        orderBy: { createdAt: "desc" },
      });
      if (origJournal) {
        await reverseJournalEntry(tx, {
          businessId,
          journalEntryId: origJournal.id,
          sourceType: "EXPENSE_VOID",
          sourceId: expenseId,
          reason: `Voided expense: ${reason}`,
          createdByUserId: actorId,
        });
      }
      return { expense };
    });

    if ("error" in result && result.error) {
      return fail(res, result.error.status, result.error.code, result.error.message);
    }
    send(res, formatExpense(result.expense));
  });
}
