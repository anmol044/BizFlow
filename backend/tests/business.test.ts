import { expect, it, vi } from "vitest";
import request from "supertest";
import type { PrismaClient } from "@prisma/client";
import { createApp } from "../src/app.js";
const userId = crypto.randomUUID();
const findFirst = vi.fn().mockResolvedValue(null);
const findMany = vi.fn().mockResolvedValue([]);
const create = vi.fn().mockResolvedValue({ name: "Shop" });
const db = {
  businessMember: { findFirst },
  business: { findMany, create },
} as unknown as PrismaClient;
const api = request(
  createApp(db, "http://localhost:5173", (_req, res, next) => {
    res.locals.userId = userId;
    next();
  }),
);
const path = "/api/v1/businesses";
it("checks active membership before reading a profile", async () => {
  const businessId = crypto.randomUUID();
  await api.get(path + "/" + businessId).expect(404);
  expect(findFirst).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { businessId, userId, business: { archivedAt: null } },
    }),
  );
});
it("limits lists by membership", async () => {
  await api.get(path + "?page=2&limit=5").expect(200);
  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({ members: { some: { userId } } }),
      take: 5,
      skip: 5,
    }),
  );
});
it("rejects owner injection and malformed input", async () => {
  await api
    .post(path)
    .send({ name: "Shop", userId: crypto.randomUUID() })
    .expect(400);
  await api.post(path).send({ name: " " }).expect(400);
  await api.get(path + "?limit=999").expect(400);
});
it("uses the authenticated creator as owner", async () => {
  await api.post(path).send({ name: "Shop" }).expect(201);
  expect(create).toHaveBeenCalledWith({
    data: {
      name: "Shop",
      audits: { create: { actorId: userId, action: "business.created" } },
      members: { create: { role: "OWNER", userId } },
      settings: { create: {} },
    },
  });
});

it("reports unavailable databases without exposing connection errors", async () => {
  const check = vi
    .fn()
    .mockRejectedValueOnce(new Error("connection details"))
    .mockResolvedValueOnce(0);
  const probe = request(
    createApp(
      { business: { count: check } } as unknown as PrismaClient,
      "http://localhost:5173",
      (_req, res) => res.sendStatus(401),
    ),
  );
  await probe
    .get("/api/v1/ready")
    .expect(503, { success: false, error: { code: "DATABASE_UNAVAILABLE" } });
  await probe
    .get("/api/v1/ready")
    .expect(200, { success: true, data: { status: "ready" } });
});

it("applies the request limit and sends a retry interval", async () => {
  const local = request(
    createApp(db, "http://localhost:5173", (_req, _res, next) => next()),
  );
  for (let i = 0; i < 120; i++) await local.get("/api/v1/health").expect(200);
  const limited = await local.get("/api/v1/health").expect(429);
  expect(limited.body.error.code).toBe("RATE_LIMITED");
  expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);
}, 15000);
it("limits authentication traffic independently from the general API", async () => {
  const origin = "http://localhost:5173";
  const local = request(createApp(db, origin, { secret: crypto.randomUUID() }));
  const refresh = () =>
    local.post("/api/v1/auth/refresh").set("Origin", origin);
  for (let i = 0; i < 20; i++) await refresh().expect(401);
  await refresh().expect(429);
  await local.get("/api/v1/health").expect(200);
});
