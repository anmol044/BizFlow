import { Router, type RequestHandler } from "express";
import { Prisma, type PrismaClient, type Role } from "@prisma/client";
import { z } from "zod";
import { fail, send } from "./http.js";

const ZERO = new Prisma.Decimal(0);
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 86400000;
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export type TimeSlotKey = "MORNING" | "AFTERNOON" | "EVENING" | "NIGHT";

export const SLOT_META: Array<{ key: TimeSlotKey; label: string }> = [
  { key: "MORNING", label: "Morning (6 AM–12 PM)" },
  { key: "AFTERNOON", label: "Afternoon (12–5 PM)" },
  { key: "EVENING", label: "Evening (5–9 PM)" },
  { key: "NIGHT", label: "Night (9 PM–6 AM)" },
];

function toIstParts(date: Date) {
  const s = new Date(date.getTime() + IST_OFFSET_MS);
  return {
    year: s.getUTCFullYear(),
    month: s.getUTCMonth(), // 0-11
    day: s.getUTCDate(),
    dow: s.getUTCDay(), // 0=Sun..6=Sat
    hour: s.getUTCHours(),
    minute: s.getUTCMinutes(),
    second: s.getUTCSeconds(),
  };
}

export function istDayStart(date = new Date()): Date {
  const p = toIstParts(date);
  return new Date(Date.UTC(p.year, p.month, p.day) - IST_OFFSET_MS);
}

export function parseIstDateBound(raw: string, endExclusive: boolean): Date | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [y, m, d] = raw.split("-").map(Number);
    const base = Date.UTC(y, m - 1, d) - IST_OFFSET_MS;
    return new Date(endExclusive ? base + DAY_MS : base);
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatIstDateKey(date: Date): string {
  const p = toIstParts(date);
  return `${p.year}-${String(p.month + 1).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

export function formatIstDisplayDate(date: Date): string {
  const p = toIstParts(date);
  return `${String(p.day).padStart(2, "0")} ${MONTHS[p.month]} ${p.year}`;
}

export function formatIstTime(date: Date): string {
  const p = toIstParts(date);
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}:${String(p.second).padStart(2, "0")}`;
}

export function istWeekBucket(date: Date): { key: string; label: string } {
  const p = toIstParts(date);
  const diffToMonday = p.dow === 0 ? -6 : 1 - p.dow;
  const mon = new Date(Date.UTC(p.year, p.month, p.day + diffToMonday));
  const key = `${mon.getUTCFullYear()}-${String(mon.getUTCMonth() + 1).padStart(2, "0")}-${String(mon.getUTCDate()).padStart(2, "0")}`;
  const label = `Week of ${String(mon.getUTCDate()).padStart(2, "0")} ${MONTHS[mon.getUTCMonth()]}`;
  return { key, label };
}

export function istMonthBucket(date: Date): { key: string; label: string } {
  const p = toIstParts(date);
  const key = `${p.year}-${String(p.month + 1).padStart(2, "0")}`;
  const label = `${MONTHS[p.month]} ${p.year}`;
  return { key, label };
}

export function istTimeSlot(date: Date): { key: TimeSlotKey; label: string } {
  const { hour } = toIstParts(date);
  if (hour >= 6 && hour < 12) return SLOT_META[0];
  if (hour >= 12 && hour < 17) return SLOT_META[1];
  if (hour >= 17 && hour < 21) return SLOT_META[2];
  return SLOT_META[3];
}

export function neutralizeCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

const byStaffQuery = z.strictObject({
  from: z.string().trim().max(40).optional(),
  to: z.string().trim().max(40).optional(),
  paymentStatus: z.enum(["PAID", "PARTIAL", "DUE"]).optional(),
});

const byTimeQuery = z.strictObject({
  from: z.string().trim().max(40).optional(),
  to: z.string().trim().max(40).optional(),
  groupBy: z.enum(["day", "week", "month", "slot"]).default("day"),
  staffId: z.uuid().optional(),
});

const exportQuery = z.strictObject({
  from: z.string().trim().max(40).optional(),
  to: z.string().trim().max(40).optional(),
  staffId: z.uuid().optional(),
  paymentStatus: z.enum(["PAID", "PARTIAL", "DUE"]).optional(),
  method: z
    .enum(["CASH", "UPI", "DEBIT_CARD", "CREDIT_CARD", "UDHAAR"])
    .optional(),
  q: z.string().trim().max(100).optional(),
});

export function buildIstRangeFilter(
  from?: string,
  to?: string,
): { filter?: Prisma.DateTimeFilter; error?: string } {
  if (!from && !to) return {};
  const filter: Prisma.DateTimeFilter = {};
  if (from) {
    const start = parseIstDateBound(from, false);
    if (!start) return { error: "Invalid start date." };
    filter.gte = start;
  }
  if (to) {
    const isDay = /^\d{4}-\d{2}-\d{2}$/.test(to);
    const end = parseIstDateBound(to, isDay);
    if (!end) return { error: "Invalid end date." };
    if (isDay) filter.lt = end;
    else filter.lte = end;
  }
  return { filter };
}

export function attachInvoiceRoutes(
  router: Router,
  db: PrismaClient,
  manager: RequestHandler,
) {
  router.get("/:id/invoices/summary/by-staff", manager, async (req, res) => {
    const query = byStaffQuery.parse(req.query);
    const businessId = res.locals.member.businessId as string;

    const range = buildIstRangeFilter(query.from, query.to);
    if (range.error) return fail(res, 400, "INVALID_INPUT", range.error);

    const where: Prisma.BillWhereInput = {
      businessId,
      status: "COMPLETED",
    };
    if (range.filter) where.createdAt = range.filter;
    if (query.paymentStatus) where.paymentStatus = query.paymentStatus;

    const [bills, members] = await Promise.all([
      db.bill.findMany({
        where,
        include: {
          createdBy: { select: { id: true, name: true } },
          payments: { select: { method: true, amount: true } },
          settlements: { select: { amount: true } },
        },
      }),
      db.businessMember.findMany({
        where: { businessId },
        select: { userId: true, role: true },
      }),
    ]);

    const roleMap = new Map<string, Role>(
      members.map((m) => [m.userId, m.role]),
    );

    type StaffAcc = {
      staffId: string;
      name: string;
      role: Role;
      billCount: number;
      totalBilled: Prisma.Decimal;
      collectedAtBilling: Prisma.Decimal;
      settledLater: Prisma.Decimal;
      totalCollected: Prisma.Decimal;
      totalDue: Prisma.Decimal;
      cashTotal: Prisma.Decimal;
      upiTotal: Prisma.Decimal;
      debitCardTotal: Prisma.Decimal;
      creditCardTotal: Prisma.Decimal;
      udhaarIssued: Prisma.Decimal;
    };

    const grouped = new Map<string, StaffAcc>();
    for (const bill of bills) {
      let acc = grouped.get(bill.createdByUserId);
      if (!acc) {
        acc = {
          staffId: bill.createdByUserId,
          name: bill.createdBy.name,
          role: roleMap.get(bill.createdByUserId) ?? "EMPLOYEE",
          billCount: 0,
          totalBilled: ZERO,
          collectedAtBilling: ZERO,
          settledLater: ZERO,
          totalCollected: ZERO,
          totalDue: ZERO,
          cashTotal: ZERO,
          upiTotal: ZERO,
          debitCardTotal: ZERO,
          creditCardTotal: ZERO,
          udhaarIssued: ZERO,
        };
        grouped.set(bill.createdByUserId, acc);
      }

      acc.billCount += 1;
      acc.totalBilled = acc.totalBilled.plus(bill.grandTotal);
      acc.totalCollected = acc.totalCollected.plus(bill.amountPaid);
      acc.totalDue = acc.totalDue.plus(bill.amountDue);

      for (const p of bill.payments) {
        if (p.method === "CASH") {
          acc.cashTotal = acc.cashTotal.plus(p.amount);
          acc.collectedAtBilling = acc.collectedAtBilling.plus(p.amount);
        } else if (p.method === "UPI") {
          acc.upiTotal = acc.upiTotal.plus(p.amount);
          acc.collectedAtBilling = acc.collectedAtBilling.plus(p.amount);
        } else if (p.method === "DEBIT_CARD") {
          acc.debitCardTotal = acc.debitCardTotal.plus(p.amount);
          acc.collectedAtBilling = acc.collectedAtBilling.plus(p.amount);
        } else if (p.method === "CREDIT_CARD") {
          acc.creditCardTotal = acc.creditCardTotal.plus(p.amount);
          acc.collectedAtBilling = acc.collectedAtBilling.plus(p.amount);
        } else if (p.method === "UDHAAR") {
          acc.udhaarIssued = acc.udhaarIssued.plus(p.amount);
        }
      }
      for (const s of bill.settlements) {
        acc.settledLater = acc.settledLater.plus(s.amount);
      }
    }

    const rows = Array.from(grouped.values())
      .sort((a, b) => b.totalBilled.cmp(a.totalBilled))
      .map((r) => ({
        staffId: r.staffId,
        name: r.name,
        role: r.role,
        billCount: r.billCount,
        totalBilled: r.totalBilled.toFixed(2),
        collectedAtBilling: r.collectedAtBilling.toFixed(2),
        settledLater: r.settledLater.toFixed(2),
        totalCollected: r.totalCollected.toFixed(2),
        totalDue: r.totalDue.toFixed(2),
        cashTotal: r.cashTotal.toFixed(2),
        upiTotal: r.upiTotal.toFixed(2),
        debitCardTotal: r.debitCardTotal.toFixed(2),
        creditCardTotal: r.creditCardTotal.toFixed(2),
        udhaarIssued: r.udhaarIssued.toFixed(2),
      }));

    send(res, { rows });
  });

  router.get("/:id/invoices/summary/by-time", manager, async (req, res) => {
    const query = byTimeQuery.parse(req.query);
    const businessId = res.locals.member.businessId as string;

    const range = buildIstRangeFilter(query.from, query.to);
    if (range.error) return fail(res, 400, "INVALID_INPUT", range.error);

    const where: Prisma.BillWhereInput = {
      businessId,
      status: "COMPLETED",
    };
    if (range.filter) where.createdAt = range.filter;
    if (query.staffId) where.createdByUserId = query.staffId;

    const bills = await db.bill.findMany({
      where,
      include: { payments: { select: { method: true, amount: true } } },
    });

    type BucketAcc = {
      bucketKey: string;
      label: string;
      billCount: number;
      totalBilled: Prisma.Decimal;
      totalCollected: Prisma.Decimal;
      totalDue: Prisma.Decimal;
      cashTotal: Prisma.Decimal;
      upiTotal: Prisma.Decimal;
      cardTotal: Prisma.Decimal;
      udhaarIssued: Prisma.Decimal;
    };

    const makeEmpty = (bucketKey: string, label: string): BucketAcc => ({
      bucketKey,
      label,
      billCount: 0,
      totalBilled: ZERO,
      totalCollected: ZERO,
      totalDue: ZERO,
      cashTotal: ZERO,
      upiTotal: ZERO,
      cardTotal: ZERO,
      udhaarIssued: ZERO,
    });

    const buckets = new Map<string, BucketAcc>();
    if (query.groupBy === "slot") {
      for (const s of SLOT_META) {
        buckets.set(s.key, makeEmpty(s.key, s.label));
      }
    }

    for (const bill of bills) {
      let key: string;
      let label: string;
      if (query.groupBy === "day") {
        key = formatIstDateKey(bill.createdAt);
        label = formatIstDisplayDate(bill.createdAt);
      } else if (query.groupBy === "week") {
        const w = istWeekBucket(bill.createdAt);
        key = w.key;
        label = w.label;
      } else if (query.groupBy === "month") {
        const m = istMonthBucket(bill.createdAt);
        key = m.key;
        label = m.label;
      } else {
        const s = istTimeSlot(bill.createdAt);
        key = s.key;
        label = s.label;
      }

      let acc = buckets.get(key);
      if (!acc) {
        acc = makeEmpty(key, label);
        buckets.set(key, acc);
      }
      acc.billCount += 1;
      acc.totalBilled = acc.totalBilled.plus(bill.grandTotal);
      acc.totalCollected = acc.totalCollected.plus(bill.amountPaid);
      acc.totalDue = acc.totalDue.plus(bill.amountDue);
      for (const p of bill.payments) {
        if (p.method === "CASH") acc.cashTotal = acc.cashTotal.plus(p.amount);
        else if (p.method === "UPI") acc.upiTotal = acc.upiTotal.plus(p.amount);
        else if (p.method === "DEBIT_CARD" || p.method === "CREDIT_CARD") {
          acc.cardTotal = acc.cardTotal.plus(p.amount);
        } else if (p.method === "UDHAAR") {
          acc.udhaarIssued = acc.udhaarIssued.plus(p.amount);
        }
      }
    }

    const ordered =
      query.groupBy === "slot"
        ? SLOT_META.map((s) => buckets.get(s.key)!)
        : Array.from(buckets.values()).sort((a, b) =>
            a.bucketKey.localeCompare(b.bucketKey),
          );

    send(res, {
      groupBy: query.groupBy,
      rows: ordered.map((r) => ({
        bucketKey: r.bucketKey,
        label: r.label,
        billCount: r.billCount,
        totalBilled: r.totalBilled.toFixed(2),
        totalCollected: r.totalCollected.toFixed(2),
        totalDue: r.totalDue.toFixed(2),
        cashTotal: r.cashTotal.toFixed(2),
        upiTotal: r.upiTotal.toFixed(2),
        cardTotal: r.cardTotal.toFixed(2),
        udhaarIssued: r.udhaarIssued.toFixed(2),
      })),
    });
  });

  router.get("/:id/invoices/export", manager, async (req, res) => {
    const query = exportQuery.parse(req.query);
    const businessId = res.locals.member.businessId as string;

    const range = buildIstRangeFilter(query.from, query.to);
    if (range.error) return fail(res, 400, "INVALID_INPUT", range.error);

    const where: Prisma.BillWhereInput = { businessId };
    if (range.filter) where.createdAt = range.filter;
    if (query.staffId) where.createdByUserId = query.staffId;
    if (query.paymentStatus) where.paymentStatus = query.paymentStatus;
    if (query.method) where.payments = { some: { method: query.method } };
    if (query.q) {
      where.OR = [
        { billNumber: { contains: query.q, mode: "insensitive" } },
        { customer: { name: { contains: query.q, mode: "insensitive" } } },
        { customer: { phone: { contains: query.q, mode: "insensitive" } } },
        { createdBy: { name: { contains: query.q, mode: "insensitive" } } },
      ];
    }

    const total = await db.bill.count({ where });
    if (total > 10000) {
      return fail(
        res,
        400,
        "EXPORT_TOO_LARGE",
        "Export exceeds 10,000 invoices. Narrow the date range and try again.",
      );
    }

    const bills = await db.bill.findMany({
      where,
      include: {
        customer: { select: { name: true, phone: true } },
        createdBy: { select: { name: true } },
        payments: { select: { method: true } },
      },
      orderBy: [{ createdAt: "asc" }, { billNumber: "asc" }],
    });

    const header = [
      "Bill Number",
      "Date (IST)",
      "Time (IST)",
      "Billed By",
      "Customer Name",
      "Customer Phone",
      "Subtotal",
      "Discount",
      "Taxable Value",
      "CGST (Est. 50%)",
      "SGST (Est. 50%)",
      "Total GST",
      "Grand Total",
      "Payment Modes",
      "Amount Paid",
      "Amount Due",
      "Payment Status",
    ];

    const lines = [header.map(neutralizeCsvCell).join(",")];
    for (const b of bills) {
      const halfGst = b.totalGst
        .div(2)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      const sgst = b.totalGst.minus(halfGst);
      const modes = Array.from(new Set(b.payments.map((p) => p.method))).join(
        " + ",
      );
      const row = [
        b.billNumber,
        formatIstDateKey(b.createdAt),
        formatIstTime(b.createdAt),
        b.createdBy.name,
        b.customer?.name ?? "Walk-in",
        b.customer?.phone ?? "",
        b.subtotal.toFixed(2),
        b.discountAmount.toFixed(2),
        b.taxableValue.toFixed(2),
        halfGst.toFixed(2),
        sgst.toFixed(2),
        b.totalGst.toFixed(2),
        b.grandTotal.toFixed(2),
        modes,
        b.amountPaid.toFixed(2),
        b.amountDue.toFixed(2),
        b.paymentStatus,
      ];
      lines.push(row.map(neutralizeCsvCell).join(","));
    }

    const fromSlug = (query.from ?? "all").replace(/[^0-9-]/g, "") || "all";
    const toSlug = (query.to ?? "all").replace(/[^0-9-]/g, "") || "all";
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="bizflow-invoices-${fromSlug}-to-${toSlug}.csv"`,
    );
    res.status(200).send(lines.join("\r\n"));
  });
}
