import { database } from "../src/database.js";
import { it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
it("isolates drawers, reconciles split tenders and preserves concurrent closing history", async () => {
  const url = new URL(process.env.TEST_DATABASE_URL ?? "");
  if (
    url.hostname !== "127.0.0.1" ||
    url.pathname !== "/bizflow_test" ||
    url.search
  )
    throw Error("Use isolated database");
  const db = database(url.href);
  try {
    const uuid = () => crypto.randomUUID();
    const user = () =>
      db.user.create({
        data: {
          name: "Test",
          email: uuid() + "@example.com",
          passwordHash: "disabled",
        },
      });
    const owner = await user(),
      employee = await user(),
      manager = await user();
    const client = (id: string) =>
      request(
        createApp(db, "http://localhost:5173", (_req, res, next) => {
          res.locals.userId = id;
          next();
        }),
      );
    const a = client(owner.id),
      e = client(employee.id),
      m = client(manager.id);
    const shop = async () =>
      (await a.post("/api/v1/businesses").send({ name: "Store" }).expect(201))
        .body.data.id;
    const businessId = await shop(),
      other = await shop();
    await db.businessMember.createMany({
      data: [
        { businessId, userId: employee.id, role: "EMPLOYEE" },
        { businessId, userId: manager.id, role: "MANAGER" },
      ],
    });
    const root = "/api/v1/businesses/" + businessId,
      base = root + "/operations",
      customers = base + "/customers",
      orders = base + "/purchases",
      sales = root + "/invoices";
    const profile = async () =>
      (await e.post(customers).send({ name: "Jay" }).expect(201)).body.data.id;
    const customerId = await profile(),
      second = await profile();
    expect(second).not.toBe(customerId);
    await e.get(base + "/suppliers").expect(403);

    await e.post(orders).expect(403);
    await e
      .patch(customers + "/" + customerId)
      .send({ name: "Bob" })
      .expect(403);
    await e
      .get("/api/v1/businesses/" + other + "/operations/customers")
      .expect(404);
    const productId = (
      await a
        .post(root + "/inventory/products")
        .send({
          name: "Tea",
          sku: "TEA",
          barcode: "",
          category: "Tea",
          unit: "kg",
          stock: "5",
          minimum: "1",
          sellingPrice: "20",
          purchasePrice: "7",
        })
        .expect(201)
    ).body.data.id;

    const date = new Date().toLocaleDateString("sv-SE", {
        timeZone: "Asia/Kolkata",
      }),
      path = root + "/galla",
      query = path + "?date=" + date;
    const read = async () => (await m.get(query).expect(200)).body.data;
    const stamp = async () => {
      const { version, digest } = await read();
      return { date, version, digest, note: "" };
    };
    await e
      .get("/api/v1/businesses/" + other + "/galla?date=" + date)
      .expect(404);
    const open = { ...(await stamp()), action: "OPEN", cash: "100" };
    await e.post(path).send(open).expect(403);
    await m.post(path).send(open).expect(200);
    await m.post(path).send(open).expect(409);
    expect((await e.get(query).expect(200)).body.data).not.toHaveProperty(
      "live",
    );
    const before = await stamp();
    await e
      .post(sales)
      .send({
        requestId: uuid(),
        customerId,
        customer: "Jay",
        tender: { cash: "10", upi: "6", card: "4" },
        lines: [{ productId, quantity: "1", price: "20" }],
      })
      .expect(201);
    // Older invoices can receive payments today, including at the IST boundary.
    await db.sale.updateMany({
      where: { businessId },
      data: { createdAt: new Date(Date.parse(date + "T00:00:00+05:30") - 1) },
    });
    expect((await read()).live.expected).toEqual({
      cash: "110.00",
      upi: "6.00",
      card: "4.00",
    });
    await e
      .post(path)
      .send({ ...before, action: "HANDOVER", cash: "109", note: "Evening" })
      .expect(409);
    await e
      .post(path)
      .send({
        ...(await stamp()),
        action: "HANDOVER",
        cash: "109",
        note: "Short one",
      })
      .expect(200);
    const close = {
      ...(await stamp()),
      action: "CLOSE",
      cash: "109",
      upi: "6",
      card: "4",
    };
    await e.post(path).send(close).expect(403);
    await m.post(path).send(close).expect(400);
    const results = await Promise.all(
      [a, m].map((c) => c.post(path).send({ ...close, note: "Short one" })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await read()).history[0].snapshot.diff).toBe("-1.00");
    await m
      .post(base + "/expenses")
      .send({
        requestId: uuid(),
        category: "Rent",
        method: "CASH",
        description: "Late expense",
        date,
        amount: "0.01",
      })
      .expect(201);
    const frozen = await read();
    expect(frozen.changed).toBe(true);
    expect(frozen.live.expected.cash).toBe("109.99");
    expect(frozen.history[0].snapshot.expected.cash).toBe("110.00");
    const reopen = { ...(await stamp()), action: "REOPEN" };
    await m
      .post(path)
      .send({ ...reopen, note: "Review" })
      .expect(403);
    await a.post(path).send(reopen).expect(400);
    await a
      .post(path)
      .send({ ...reopen, note: "Late expense" })
      .expect(200);
    expect((await read()).closed).toBe(false);
    expect(
      await db.auditLog.count({
        where: { businessId, action: { startsWith: "drawer." } },
      }),
    ).toBe(4);
  } finally {
    await db.$disconnect();
  }
}, 30000);
