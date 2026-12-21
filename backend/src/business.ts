import {
  digest,
  email,
  password,
  token,
  username,
  type Security,
} from "./auth.js";
import bcrypt from "bcryptjs";
import { Router, type RequestHandler } from "express";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { send, fail } from "./http.js";
import { attachInventoryRoutes } from "./inventory.js";
import { attachBillingRoutes } from "./billing.js";
import { attachExpenseRoutes } from "./expenses.js";
import { attachInvoiceRoutes } from "./invoices.js";
import { attachPurchaseRoutes } from "./purchases.js";
import { attachAccountingRoutes } from "./accounting.js";
import { attachDashboardRoutes } from "./dashboard.js";
import { attachReturnRoutes } from "./returns.js";
import { attachCashCloseRoutes } from "./cashClose.js";
const profile = z.strictObject({
  name: z.string().trim().min(1).max(120),
  address: z.string().trim().max(500).optional(),
  phone: z
    .string()
    .regex(/^\+?[0-9]{7,15}$/)
    .optional(),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/)
    .optional(),
});
const listing = z.strictObject({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(100).optional(),
  sort: z.enum(["asc", "desc"]).default("asc"),
});
export function businesses(
  db: PrismaClient,
  authenticate: RequestHandler,
  deliver?: Security["deliver"],
) {
  const router = Router();
  router.use(authenticate);
  router.post("/", async (req, res) => {
    const input = profile.parse(req.body);
    const business = await db.business.create({
      data: {
        ...input,
        audits: {
          create: { actorId: res.locals.userId, action: "business.created" },
        },
        settings: { create: {} },
        members: { create: { userId: res.locals.userId, role: "OWNER" } },
      },
    });
    send(res, business, 201);
  });
  router.get("/", async (req, res) => {
    const { q, page, limit, sort } = listing.parse(req.query);
    send(
      res,
      await db.business.findMany({
        where: {
          archivedAt: null,
          members: { some: { userId: res.locals.userId, isActive: true } },
          name: { contains: q, mode: "insensitive" },
        },
        orderBy: [{ name: sort }, { id: "asc" }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    );
  });
  router.use("/:id", async (req, res, next) => {
    const businessId = z.uuid().parse(req.params.id);
    const member = await db.businessMember.findFirst({
      where: {
        businessId,
        userId: res.locals.userId,
        isActive: true,
        business: { archivedAt: null },
      },
      include: { business: { include: { settings: true } } },
    });
    if (!member) return fail(res, 404, "NOT_FOUND");
    res.locals.member = member;
    next();
  });
  router.get("/:id", (_req, res) =>
    send(res, { ...res.locals.member.business, role: res.locals.member.role }),
  );
  const owner: RequestHandler = (_req, res, next) =>
    res.locals.member.role === "OWNER" ? next() : fail(res, 403, "FORBIDDEN");
  const manager: RequestHandler = (_req, res, next) =>
    res.locals.member.role === "EMPLOYEE"
      ? fail(res, 403, "FORBIDDEN")
      : next();
  const role = z.enum(["MANAGER", "EMPLOYEE"]);
  const staffCreate = z.strictObject({
    name: z.string().trim().min(1).max(100),
    username,
    password,
    role: z.enum(["OWNER", "MANAGER", "EMPLOYEE"]).default("EMPLOYEE"),
  });
  const staffUpdate = z
    .strictObject({
      isActive: z.boolean().optional(),
      password: password.optional(),
    })
    .refine((v) => v.isActive !== undefined || v.password !== undefined);
  router.get("/:id/members", manager, async (req, res) => {
    const { limit, page } = listing.parse(req.query);
    send(
      res,
      await db.businessMember.findMany({
        where: { businessId: res.locals.member.businessId },
        select: {
          role: true,
          isActive: true,
          user: { select: { id: true, name: true, email: true, loginId: true } },
        },
        orderBy: { userId: "asc" },
        take: limit,
        skip: (page - 1) * limit,
      }),
    );
  });
  router.post("/:id/staff", manager, async (req, res) => {
    const input = staffCreate.parse(req.body);
    if (input.role === "OWNER") return fail(res, 403, "FORBIDDEN");
    if (res.locals.member.role !== "OWNER" && input.role !== "EMPLOYEE")
      return fail(res, 403, "FORBIDDEN");
    const businessId = res.locals.member.businessId;
    const actorId = res.locals.userId;
    const passwordHash = await bcrypt.hash(input.password, 12);
    const created = await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: input.name,
          loginId: input.username,
          email: null,
          passwordHash,
        },
        select: { id: true, name: true, email: true, loginId: true },
      });
      await tx.businessMember.create({
        data: {
          businessId,
          userId: user.id,
          role: input.role,
          createdById: actorId,
          isActive: true,
        },
      });
      await tx.auditLog.create({
        data: {
          businessId,
          actorId,
          targetId: user.id,
          action: "staff.created",
        },
      });
      return { ...user, role: input.role, isActive: true };
    });
    send(res, created, 201);
  });
  router.patch("/:id/staff/:userId", manager, async (req, res) => {
    const userId = z.uuid().parse(req.params.userId);
    const input = staffUpdate.parse(req.body);
    const businessId = res.locals.member.businessId;
    const actorId = res.locals.userId;
    const actorRole = res.locals.member.role;
    const passwordHash =
      input.password !== undefined
        ? await bcrypt.hash(input.password, 12)
        : undefined;
    const result = await db.$transaction(async (tx) => {
      const target = await tx.businessMember.findUnique({
        where: { businessId_userId: { businessId, userId } },
        select: {
          role: true,
          isActive: true,
          user: { select: { id: true, name: true, email: true, loginId: true } },
        },
      });
      if (!target) return { status: 404 as const, code: "NOT_FOUND" };
      if (target.role === "OWNER")
        return { status: 403 as const, code: "FORBIDDEN" };
      if (actorRole === "MANAGER" && target.role !== "EMPLOYEE")
        return { status: 403 as const, code: "FORBIDDEN" };
      let isActive = target.isActive;
      if (input.isActive !== undefined) {
        const updated = await tx.businessMember.update({
          where: { businessId_userId: { businessId, userId } },
          data: { isActive: input.isActive },
          select: { isActive: true },
        });
        isActive = updated.isActive;
        await tx.auditLog.create({
          data: {
            businessId,
            actorId,
            targetId: userId,
            action: "staff.updated",
          },
        });
      }
      if (passwordHash !== undefined) {
        await tx.user.update({
          where: { id: userId },
          data: { passwordHash },
        });
        await tx.auditLog.create({
          data: {
            businessId,
            actorId,
            targetId: userId,
            action: "staff.password_reset",
          },
        });
      }
      if (input.isActive === false || passwordHash !== undefined) {
        await tx.refreshSession.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      return {
        status: 200 as const,
        data: { ...target.user, role: target.role, isActive },
      };
    });
    if (result.status !== 200) return fail(res, result.status, result.code);
    send(res, result.data);
  });
  const receiptSettingsSelect = {
    id: true,
    name: true,
    address: true,
    phone: true,
    gstin: true,
    upiId: true,
    upiPayeeName: true,
    receiptFooter: true,
    defaultPrintFormat: true,
  } as const;
  const UPI_REGEX = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/;
  const GSTIN_REGEX = /^[0-9A-Z]{15}$/;
  const nullableTrimmed = (max: number) =>
    z
      .string()
      .trim()
      .max(max)
      .transform((s) => (s === "" ? null : s))
      .nullable()
      .optional();
  const receiptSettingsPatch = z
    .strictObject({
      name: z.string().trim().min(1).max(120).optional(),
      address: nullableTrimmed(300),
      phone: nullableTrimmed(20),
      gstin: z
        .string()
        .trim()
        .transform((s) => (s === "" ? null : s.toUpperCase()))
        .refine((s) => s === null || GSTIN_REGEX.test(s), "GSTIN must be 15 uppercase alphanumeric characters")
        .nullable()
        .optional(),
      upiId: z
        .string()
        .trim()
        .transform((s) => (s === "" ? null : s))
        .refine((s) => s === null || UPI_REGEX.test(s), "Invalid UPI ID format (e.g. shop@upi)")
        .nullable()
        .optional(),
      upiPayeeName: nullableTrimmed(120),
      receiptFooter: nullableTrimmed(200),
      defaultPrintFormat: z.enum(["THERMAL_58", "THERMAL_80", "A4"]).optional(),
    })
    .refine((v) => Object.keys(v).length > 0);
  router.get("/:id/settings", async (_req, res) => {
    const biz = await db.business.findUnique({
      where: { id: res.locals.member.businessId },
      select: receiptSettingsSelect,
    });
    if (!biz) return fail(res, 404, "NOT_FOUND");
    send(res, {
      ...biz,
      upiPayeeName: biz.upiPayeeName ?? biz.name,
      receiptFooter: biz.receiptFooter ?? "Thank you! Visit again.",
    });
  });
  router.patch("/:id/settings", owner, async (req, res) => {
    const data = receiptSettingsPatch.parse(req.body);
    const updated = await db.business.update({
      where: { id: res.locals.member.businessId },
      data: {
        ...data,
        audits: {
          create: {
            actorId: res.locals.userId,
            action: "business.settings_updated",
          },
        },
      },
      select: receiptSettingsSelect,
    });
    send(res, {
      ...updated,
      upiPayeeName: updated.upiPayeeName ?? updated.name,
      receiptFooter: updated.receiptFooter ?? "Thank you! Visit again.",
    });
  });
  router.patch("/:id", owner, async (req, res) => {
    const { locale, ...data } = profile
      .partial()
      .extend({ locale: z.enum(["en-IN", "hi-IN", "gu-IN"]).optional() })
      .refine((v) => Object.keys(v).length > 0)
      .parse(req.body);
    send(
      res,
      await db.business.update({
        where: { id: res.locals.member.businessId },
        data: {
          ...data,
          settings: locale ? { update: { locale } } : undefined,
          audits: {
            create: { actorId: res.locals.userId, action: "business.updated" },
          },
        },
        include: { settings: true },
      }),
    );
  });
  router.post("/:id/invitations", owner, async (req, res) => {
    if (!deliver) return fail(res, 503, "MAIL_UNAVAILABLE");
    const input = z.strictObject({ email, role }).parse(req.body);
    const businessId = res.locals.member.businessId,
      raw = token();
    const data = {
      businessId,
      ...input,
      digest: digest(raw),
      expiresAt: new Date(Date.now() + 86400000),
      acceptedAt: null,
    };
    await db.$transaction([
      db.invitation.upsert({
        where: { businessId_email: { businessId, email: input.email } },
        create: data,
        update: data,
      }),
      db.auditLog.create({
        data: {
          businessId,
          actorId: res.locals.userId,
          action: "member.invited",
        },
      }),
    ]);
    try {
      await deliver(input.email, "accept-invitation", raw);
    } catch {
      return fail(res, 503, "MAIL_UNAVAILABLE");
    }
    send(res, null, 202);
  });
  const change: RequestHandler = async (req, res) => {
    const businessId = res.locals.member.businessId,
      userId = z.uuid().parse(req.params.userId);
    const update =
      req.method === "PATCH" ? z.strictObject({ role }).parse(req.body) : null;
    const where = { businessId, userId, role: { not: "OWNER" as const } };
    const ok = await db.$transaction(async (tx) => {
      if (!update) {
        const member = await tx.businessMember.findFirst({
          where,
          select: { user: { select: { email: true } } },
        });
        if (!member) return false;
        if(member.user.email)await tx.invitation.updateMany({
          where: { businessId, email: member.user.email, acceptedAt: null },
          data: { expiresAt: new Date(), digest: digest(token()) },
        });
      }
      const result = update
        ? await tx.businessMember.updateMany({ where, data: update })
        : await tx.businessMember.deleteMany({ where });
      if (!result.count) return false;
      await tx.auditLog.create({
        data: {
          actorId: res.locals.userId,
          businessId,
          targetId: userId,
          action: update ? "member." + update.role : "member.removed",
        },
      });
      return true;
    });
    if (!ok) return fail(res, 404, "NOT_FOUND");
    send(res, null);
  };
  router
    .route("/:id/members/:userId")
    .patch(owner, change)
    .delete(owner, change);
  attachInventoryRoutes(router, db, manager);
  attachBillingRoutes(router, db, manager);
  attachExpenseRoutes(router, db, manager);
  attachInvoiceRoutes(router, db, manager);
  attachPurchaseRoutes(router, db, manager);
  attachAccountingRoutes(router, db, owner);
  attachDashboardRoutes(router, db, owner, manager);
  attachReturnRoutes(router, db, manager);
  attachCashCloseRoutes(router, db, owner, manager);
  return router;
}
