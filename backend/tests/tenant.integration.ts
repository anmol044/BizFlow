import { database } from "../src/database.js";
import { it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";

it("isolates two tenants and commits ownership and audit history together", async () => {
  const url = new URL(process.env.TEST_DATABASE_URL ?? "");
  if (
    url.hostname !== "127.0.0.1" ||
    url.pathname !== "/bizflow_test" ||
    url.search
  )
    throw Error("Use an isolated local bizflow_test database");
  const db = database(url.href);
  try {
    const makeUser = () =>
      db.user.create({
        data: {
          name: "Fixture",
          email: crypto.randomUUID() + "@example.invalid",
          passwordHash: "disabled",
        },
      });
    const owner = await makeUser(),
      other = await makeUser();
    const client = (id: string) =>
      request(
        createApp(db, "http://localhost:5173", (_req, res, next) => {
          res.locals.userId = id;
          next();
        }),
      );
    const path = "/api/v1/businesses";
    const result = await client(owner.id)
      .post(path)
      .send({ name: "Test Shop" })
      .expect(201);
    const businessId = result.body.data.id;
    await db.customer.createMany({
      data: [
        { businessId, name: "Sam" },
        { businessId, name: "Sam" },
      ],
    });
    expect(
      await db.customer.count({ where: { businessId, name: "Sam" } }),
    ).toBe(2);
    await db.supplier.create({
      data: { businessId, name: "Test supplier", leadDays: 3 },
    });
    await db.expenseCategory.create({
      data: { businessId, name: "Transport", normalized: "transport" },
    });
    const detail = path + "/" + businessId;
    const activity = detail + "/activity";
    await client(other.id).get(activity).expect(404);
    await client(owner.id)
      .get(activity + "?days=0")
      .expect(400);
    expect(
      (await client(owner.id).get(activity).expect(200)).body.data.stock.total,
    ).toBe(0);
    const profile = await client(owner.id).get(detail).expect(200);
    expect(profile.body.data.role).toBe("OWNER");
    expect(profile.body.data.settings.locale).toBe("en-IN");
    await client(other.id).get(detail).expect(404);
    expect((await client(other.id).get(path).expect(200)).body.data).toEqual(
      [],
    );
    expect(
      await db.auditLog.count({
        where: { businessId, actorId: owner.id, action: "business.created" },
      }),
    ).toBe(1);
    const second = await client(other.id)
      .post(path)
      .send({ name: "Other shop" })
      .expect(201);
    const categoryPath = detail + "/inventory/categories";
    await db.category.createMany({
      data: [
        { businessId, name: "Rice", normalized: "rice" },
        { businessId: second.body.data.id, name: "Oil", normalized: "oil" },
      ],
    });
    const categories = await client(owner.id).get(categoryPath).expect(200);
    expect(categories.body.data).toEqual([
      { id: expect.any(String), name: "Rice" },
    ]);
    await client(other.id).get(categoryPath).expect(404);
    const productPath = detail + "/inventory/products";
    const product = {
      name: "Basmati Rice",
      sku: "RICE-1",
      barcode: "00057",
      unit: "kg",
      categoryId: categories.body.data[0].id,
      businessId,
    };
    const created = await db.product.create({ data: product });
    await db.product.update({
      where: { id: created.id },
      data: { stock: "4", createdAt: new Date(Date.now() - 45 * 86400000) },
    });
    const snapshot = (
      await client(owner.id)
        .get(activity + "?days=30")
        .expect(200)
    ).body.data;
    expect(snapshot.stock).toEqual({ total: 1, healthy: 1, low: 0, out: 0 });
    expect(snapshot.notes[0].reason).toContain("no sales");
    expect(
      (await client(owner.id).get(activity + "?days=60")).body.data.notes,
    ).toEqual([]);
    await expect(
      db.product.create({
        data: { ...product, businessId: second.body.data.id },
      }),
    ).rejects.toMatchObject({ code: "P2003" });
    await client(other.id).get(productPath).expect(404);
    for (const q of ["basmati", "rice-1", "00057"]) {
      const result = await client(owner.id)
        .get(productPath)
        .query({ q, categoryId: product.categoryId })
        .expect(200);
      expect(result.body.data.total).toBe(1);
    }
    expect(
      (await client(owner.id).get(productPath).query({ q: "%" })).body.data
        .total,
    ).toBe(0);
    await db.business.update({
      where: { id: businessId },
      data: { archivedAt: new Date() },
    });
    await client(owner.id).get(detail).expect(404);
    await client(owner.id).get(categoryPath).expect(404);
    await client(owner.id).get(activity).expect(404);
  } finally {
    await db.$disconnect();
  }
});
