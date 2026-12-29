import bcrypt from "bcryptjs";
import {
  password,
  username,
  digest,
  email,
  token,
  type Security,
} from "./auth.js";
import { Router, type RequestHandler } from "express";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { send, fail } from "./http.js";
import { operations } from "./operations.js";
import { invoices } from "./invoices.js";
import { inventory } from "./inventory.js";
import { galla } from "./galla.js";
import { accounting } from "./accounting.js";
import { analytics } from "./analytics.js";
import { activity } from "./activity.js";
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
    if (res.locals.user?.managedById) return fail(res, 403, "FORBIDDEN");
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
          id: res.locals.user?.managedById ?? undefined,
          members: { some: { userId: res.locals.userId } },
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
    if (
      res.locals.user?.managedById &&
      res.locals.user.managedById !== businessId
    )
      return fail(res, 404, "NOT_FOUND");
    const member = await db.businessMember.findFirst({
      where: {
        businessId,
        userId: res.locals.userId,
        business: { archivedAt: null },
      },
      include: { business: { include: { settings: true } } },
    });
    if (!member) return fail(res, 404, "NOT_FOUND");
    res.locals.member = member;
    next();
  });
  router.use("/:id/operations", operations(db));
  router.use("/:id/galla", galla(db));
  router.use("/:id/accounting", accounting(db));
  router.use("/:id/analytics", analytics(db));
  router.use("/:id/activity", activity(db));
  router.use("/:id/invoices", invoices(db));
  router.use("/:id/inventory", inventory(db));
  router.get("/:id", (_req, res) =>
    send(res, { ...res.locals.member.business, role: res.locals.member.role }),
  );
  const owner: RequestHandler = (_req, res, next) =>
    res.locals.member.role === "OWNER" ? next() : fail(res, 403, "FORBIDDEN");
  const role = z.enum(["MANAGER", "EMPLOYEE"]);
  router.post("/:id/staff", owner, async (req, res) => {
    const {
      name,
      username: login,
      password: secret,
      role: access,
    } = z
      .strictObject({
        name: z.string().trim().min(1).max(100),
        username,
        password,
        role,
      })
      .parse(req.body);
    const businessId = res.locals.member.businessId;
    const passwordHash = await bcrypt.hash(secret, 12);
    const staff = await db.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          name,
          username: login,
          managedById: businessId,
          passwordHash,
          memberships: { create: { businessId, role: access } },
        },
        select: { id: true, name: true, username: true },
      });
      await tx.auditLog.create({
        data: {
          actorId: res.locals.userId,
          businessId,
          targetId: created.id,
          action: "staff.created." + access,
        },
      });
      return created;
    });
    send(res, staff, 201);
  });
  router.patch("/:id/staff/:userId", owner, async (req, res) => {
    const businessId = res.locals.member.businessId;
    const id = z.uuid().parse(req.params.userId);
    const input = z
      .union([
        z.strictObject({ disabled: z.boolean() }),
        z.strictObject({ password }),
      ])
      .parse(req.body);
    const hash =
      "password" in input ? await bcrypt.hash(input.password, 12) : undefined;
    const enabling = "disabled" in input && !input.disabled;
    const changed = await db.$transaction(async (tx) => {
      const result = await tx.user.updateMany({
        where: {
          id,
          managedById: businessId,
          platformAdmin: false,
          memberships: {
            some: { businessId, role: { in: ["EMPLOYEE", "MANAGER"] } },
          },
          ...(enabling ? { disabledAt: { not: null } } : {}),
        },
        data: hash
          ? { passwordHash: hash }
          : { disabledAt: enabling ? null : new Date() },
      });
      if (!result.count) return false;
      if (!enabling)
        await tx.refreshSession.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      await tx.auditLog.create({
        data: {
          actorId: res.locals.userId,
          businessId,
          targetId: id,
          action: hash
            ? "staff.password_reset"
            : enabling
              ? "staff.enabled"
              : "staff.disabled",
        },
      });
      return true;
    });
    if (!changed) return fail(res, 404, "NOT_FOUND");
    send(res, null);
  });
  router.get("/:id/members", async (req, res) => {
    if (res.locals.member.role === "EMPLOYEE")
      return fail(res, 403, "FORBIDDEN");
    const { limit, page } = listing.parse(req.query);
    send(
      res,
      await db.businessMember.findMany({
        where: { businessId: res.locals.member.businessId },
        select: {
          role: true,
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              username: true,
              disabledAt: true,
            },
          },
        },
        orderBy: { userId: "asc" },
        take: limit,
        skip: (page - 1) * limit,
      }),
    );
  });
  router.patch("/:id", owner, async (req, res) => {
    const { locale, ...data } = profile
      .partial()
      .extend({
        locale: z.enum(["en-IN", "hi-IN", "gu-IN"]).optional(),
        phone: profile.shape.phone.nullable(),
        gstin: profile.shape.gstin.nullable(),
        receiptTagline: z.string().trim().max(80).optional(),
        receiptFooter: z.string().trim().max(180).optional(),
      })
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
        if (!member.user.email) {
          await tx.user.update({
            where: { id: userId, managedById: businessId },
            data: { disabledAt: new Date() },
          });
          await tx.refreshSession.updateMany({
            where: { userId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        } else
          await tx.invitation.updateMany({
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
  return router;
}
