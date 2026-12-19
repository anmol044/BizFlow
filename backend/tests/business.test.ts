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
      where: {
        businessId,
        userId,
        isActive: true,
        business: { archivedAt: null },
      },
    }),
  );
});
it("limits lists by membership", async () => {
  await api.get(path + "?page=2&limit=5").expect(200);
  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        members: { some: { userId, isActive: true } },
      }),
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

it("enforces role and input rules on staff endpoints", async () => {
  const businessId = crypto.randomUUID();
  const targetId = crypto.randomUUID();
  const makeClient = (role: "OWNER" | "MANAGER" | "EMPLOYEE") =>
    request(
      createApp(
        {
          businessMember: {
            findFirst: vi.fn().mockResolvedValue({
              businessId,
              userId,
              role,
              isActive: true,
              business: { id: businessId, name: "Shop" },
            }),
          },
        } as unknown as PrismaClient,
        "http://localhost:5173",
        (_req, res, next) => {
          res.locals.userId = userId;
          next();
        },
      ),
    );
  const strongPassword = "StrongPassword123!";
  await makeClient("OWNER")
    .post(`${path}/${businessId}/staff`)
    .send({
      name: "Boss",
      username: "second_boss",
      password: strongPassword,
      role: "OWNER",
    })
    .expect(403);
  await makeClient("MANAGER")
    .post(`${path}/${businessId}/staff`)
    .send({
      name: "Mgr",
      username: "new_mgr",
      password: strongPassword,
      role: "MANAGER",
    })
    .expect(403);
  await makeClient("EMPLOYEE")
    .post(`${path}/${businessId}/staff`)
    .send({ name: "Cashier", username: "cashier1", password: strongPassword })
    .expect(403);
  await makeClient("OWNER")
    .post(`${path}/${businessId}/staff`)
    .send({
      name: "Bad",
      username: "bad@name",
      password: strongPassword,
    })
    .expect(400);
  await makeClient("OWNER")
    .post(`${path}/${businessId}/staff`)
    .send({ name: "Short", username: "short_pw", password: "short" })
    .expect(400);
  await makeClient("OWNER")
    .patch(`${path}/${businessId}/staff/${targetId}`)
    .send({})
    .expect(400);
  await makeClient("EMPLOYEE")
    .patch(`${path}/${businessId}/staff/${targetId}`)
    .send({ isActive: false })
    .expect(403);
});
