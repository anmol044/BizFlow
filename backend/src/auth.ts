import { Router, type RequestHandler, type Response } from "express";
import { randomBytes, createHash } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { PrismaClient, RefreshSession } from "@prisma/client";
import { send, fail, log } from "./http.js";
export type Security = {
  secret: string;
  deliver?: (to: string, kind: string, token: string) => Promise<void>;
};
export const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
export const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9_.-]{2,31}$/);
export const password = z
  .string()
  .min(12)
  .refine((p) => Buffer.byteLength(p) <= 72);
const credentials = z.strictObject({ email, password });
export const token = () => randomBytes(32).toString("hex");
export const digest = (s: string) =>
  createHash("sha256").update(s).digest("hex");
const day = 86400000;
const invalid = (res: Response) => fail(res, 401, "INVALID_SESSION");
export function authentication(
  db: PrismaClient,
  origin: string,
  options: Security,
) {
  const router = Router(),
    key = Buffer.from(options.secret);
  const cookie = {
    httpOnly: true,
    sameSite: "strict" as const,
    secure: origin.startsWith("https:"),
    path: "/api/v1",
  };
  const refreshCookie = { ...cookie, path: "/api/v1/auth" };
  async function accessIdentity(jwt: unknown) {
    if (typeof jwt !== "string") return null;
    const verified = await jwtVerify(jwt, key, {
      algorithms: ["HS256"],
      issuer: "bizflow",
      audience: "bizflow-api",
    }).catch(() => null);
    if (
      !verified ||
      typeof verified.payload.sid !== "string" ||
      !verified.payload.sub
    )
      return null;
    return { id: verified.payload.sid, userId: verified.payload.sub };
  }
  const identify: RequestHandler = async (req, res, next) => {
    const identity = await accessIdentity(req.cookies.access);
    if (!identity) return invalid(res);
    const session = await db.refreshSession.findFirst({
      where: {
        ...identity,
        user: { disabledAt: null },
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            username: true,
            managedById: true,
            platformAdmin: true,
          },
        },
      },
    });
    if (!session) return invalid(res);
    res.locals.userId = session.userId;
    res.locals.user = session.user;
    next();
  };
  async function issue(res: Response, s: RefreshSession, raw: string) {
    const jwt = await new SignJWT({ sid: s.id })
      .setSubject(s.userId)
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer("bizflow")
      .setAudience("bizflow-api")
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(key);
    res
      .cookie("access", jwt, { ...cookie, maxAge: 600000 })
      .cookie("refresh", raw, { ...refreshCookie, expires: s.expiresAt });
    send(res, { userId: s.userId });
  }
  router.get("/me", identify, (_req, res) => send(res, res.locals.user));
  router.use(
    rateLimit({
      windowMs: 60000,
      limit: 20,
      handler: (_req, res) => fail(res, 429, "RATE_LIMITED"),
    }),
  );
  router.post("/register", async (req, res) => {
    const {
      name,
      email: address,
      password: p,
    } = credentials
      .extend({ name: z.string().trim().min(1).max(100) })
      .parse(req.body);
    const user = await db.user.create({
      data: {
        name,
        email: address,
        passwordHash: await bcrypt.hash(p, 12),
        audits: { create: { action: "registered" } },
      },
      select: { id: true, name: true, email: true },
    });
    send(res, user, 201);
  });
  const dummy = bcrypt.hash(token(), 12);
  router.post("/login", async (req, res) => {
    const input = z
      .union([credentials, z.strictObject({ username, password })])
      .parse(req.body);
    const user = await db.user.findUnique({
      where:
        "username" in input
          ? { username: input.username }
          : { email: input.email },
    });
    const ok = await bcrypt.compare(
      input.password,
      user?.passwordHash ?? (await dummy),
    );
    if (!ok || !user || user.disabledAt)
      return fail(res, 401, "INVALID_CREDENTIALS");
    const raw = token();
    const session = await db.$transaction(async (tx) => {
      const current = await tx.user.update({
        where: {
          id: user.id,
          disabledAt: null,
          passwordHash: user.passwordHash,
        },
        data: { audits: { create: { action: "login" } } },
      });
      return tx.refreshSession.create({
        data: {
          userId: current.id,
          digest: digest(raw),
          expiresAt: new Date(Date.now() + 7 * day),
        },
      });
    });
    await issue(res, session, raw);
  });
  router.post("/refresh", async (req, res) => {
    const old = req.cookies.refresh;
    if (typeof old !== "string") return invalid(res);
    const raw = token();
    const [session] = await db.refreshSession.updateManyAndReturn({
      where: {
        digest: digest(old),
        user: { disabledAt: null },
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: { digest: digest(raw) },
    });
    if (!session) return invalid(res);
    await issue(res, session, raw);
  });
  router.post("/logout", async (req, res) => {
    const old = req.cookies.refresh;
    const identity = await accessIdentity(req.cookies.access);
    const sessions = [
      ...(identity ? [identity] : []),
      ...(typeof old === "string" ? [{ digest: digest(old) }] : []),
    ];
    if (sessions.length)
      await db.$transaction(async (tx) => {
        const revoked = await tx.refreshSession.updateManyAndReturn({
          where: { OR: sessions, revokedAt: null },
          data: { revokedAt: new Date() },
          select: { userId: true },
        });
        for (const session of revoked)
          await tx.auditLog.create({
            data: { actorId: session.userId, action: "logout" },
          });
      });
    res.clearCookie("access", cookie).clearCookie("refresh", refreshCookie);
    send(res, null);
  });
  router.post("/forgot-password", async (req, res) => {
    const { email: address } = z.strictObject({ email }).parse(req.body);
    if (!options.deliver) return fail(res, 503, "MAIL_UNAVAILABLE");
    const raw = token();
    const result = await db.user.updateMany({
      where: { email: address },
      data: {
        resetHash: digest(raw),
        resetUntil: new Date(Date.now() + 900000),
      },
    });
    send(res, null, 202);
    if (result.count)
      void options
        .deliver(address, "reset-password", raw)
        .catch(() => log.error("Reset delivery failed"));
  });
  router.post("/reset-password", async (req, res) => {
    const input = z
      .strictObject({ token: z.string().length(64), password })
      .parse(req.body);
    const passwordHash = await bcrypt.hash(input.password, 12);
    const ok = await db.$transaction(async (tx) => {
      const [user] = await tx.user.updateManyAndReturn({
        where: {
          resetHash: digest(input.token),
          resetUntil: { gt: new Date() },
        },
        data: { passwordHash, resetHash: null, resetUntil: null },
      });
      if (!user) return false;
      await tx.refreshSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.auditLog.create({
        data: { actorId: user.id, action: "password.reset" },
      });
      return true;
    });
    if (!ok) return fail(res, 400, "INVALID_LINK");
    send(res, null);
  });
  router.post("/accept-invitation", identify, async (req, res) => {
    const input = z
      .strictObject({ token: z.string().length(64) })
      .parse(req.body);
    if (res.locals.user.managedById) return fail(res, 403, "FORBIDDEN");
    const userId = res.locals.userId;
    const ok = await db.$transaction(async (tx) => {
      const [invite] = await tx.invitation.updateManyAndReturn({
        where: {
          digest: digest(input.token),
          email: res.locals.user.email,
          acceptedAt: null,
          expiresAt: { gt: new Date() },
          business: { archivedAt: null },
        },
        data: { acceptedAt: new Date() },
      });
      if (!invite || invite.role === "OWNER") return false;
      const { businessId, role } = invite;
      await tx.businessMember.create({ data: { businessId, userId, role } });
      await tx.auditLog.create({
        data: { businessId, actorId: userId, action: "member.joined" },
      });
      return true;
    });
    if (!ok) return fail(res, 400, "INVALID_LINK");
    send(res, null);
  });
  return { router, identify };
}
