import { database } from "../src/database.js";
import { it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
it("serializes checkout, partial collections and cancellation without leaking costs", async () => {
  const url = new URL(process.env.TEST_DATABASE_URL ?? "");
  if (
    url.hostname !== "127.0.0.1" ||
    url.pathname !== "/bizflow_test" ||
    url.search
  )
    throw Error("Use isolated database");
  const db = database(url.href);
  try {
    const user = () =>
      db.user.create({
        data: {
          name: "Test",
          email: crypto.randomUUID() + "@example.com",
          passwordHash: "disabled",
        },
      });
    const owner = await user(),
      employee = await user(),
      other = await user();
    const client = (id: string) =>
      request(
        createApp(db, "http://localhost:5173", (_req, res, next) => {
          res.locals.userId = id;
          next();
        }),
      );
    const a = client(owner.id),
      e = client(employee.id);
    const shop = (
      await a
        .post("/api/v1/businesses")
        .send({ name: "Test Store" })
        .expect(201)
    ).body.data;
    await db.businessMember.create({
      data: { businessId: shop.id, userId: employee.id, role: "EMPLOYEE" },
    });
    const base = "/api/v1/businesses/" + shop.id,
      path = base + "/invoices",
      products = base + "/inventory/products";
    const product = async (sku: string) =>
      (
        await a
          .post(products)
          .send({
            name: "Rice",
            sku,
            barcode: "",
            category: "Food",
            unit: "kg",
            stock: "1",
            minimum: "0",
            sellingPrice: "10.01",
            purchasePrice: "4.99",
          })
          .expect(201)
      ).body.data.id;
    const one = await product("r1"),
      two = await product("r2");
    const line = {
      productId: one,
      quantity: "0.5",
      price: "10.01",
      discount: "0.01",
      taxRate: "5.50",
    };
    const customerId = (
      await db.customer.create({
        data: { businessId: shop.id, name: "Test Buyer" },
      })
    ).id;
    const input = {
      customerId,
      requestId: crypto.randomUUID(),
      customer: "Test Buyer",
      paid: "1.00",
      method: "UPI",
      lines: [line],
    };
    await e
      .post(path)
      .send({ ...input, lines: [line, line] })
      .expect(400);
    await e
      .post(path)
      .send({ ...input, customerId: undefined, customer: "Walk-in" })
      .expect(409);
    await e
      .post(path)
      .send({
        ...input,
        lines: [line, { ...line, productId: two, price: "9" }],
      })
      .expect(409);
    await e
      .post(path)
      .send({ ...input, paid: "6" })
      .expect(409);
    // All failures must also undo earlier line writes, audit records and numbering.
    const where = { businessId: shop.id };
    expect(await db.sale.count({ where })).toBe(0);
    expect(await db.payment.count({ where })).toBe(0);
    expect(await db.stockMovement.count({ where })).toBe(2);
    expect(
      await db.auditLog.count({
        where: { ...where, action: "invoice.created" },
      }),
    ).toBe(0);
    for (const row of await db.product.findMany({ where }))
      expect(row.stock.toFixed()).toBe("1");
    const [first, retry] = await Promise.all(
      [1, 2].map(() => e.post(path).send(input).expect(201)),
    );
    const bill = first.body.data;
    expect(bill.id).toBe(retry.body.data.id);
    expect(bill.number).toBe("BF-000001");
    expect(bill.total).toBe("5.28");
    expect(bill.items[0]).not.toHaveProperty("cost");
    expect(bill.status).toBe("Partial");
    const byStatus = async (scope: string) =>
      (await a.get(path + "?q=rice&scope=" + scope).expect(200)).body.data
        .count;
    expect(await byStatus("partial")).toBe(1);
    const outstanding = async () =>
      (await a.get(path + "?scope=outstanding").expect(200)).body.data;
    expect((await outstanding()).rows[0].due).toBe("4.28");
    await client(other.id)
      .get(path + "?scope=outstanding")
      .expect(404);
    await a.get(path + "?scope=invalid").expect(400);
    const detail = path + "/" + bill.id;
    await client(other.id).get(detail).expect(404);
    await e
      .post(path)
      .send({ ...input, customer: "different" })
      .expect(409);
    const collect = {
      requestId: crypto.randomUUID(),
      method: "CARD",
      amount: "4.28",
    };
    await e
      .post(detail + "/payments")
      .send(collect)
      .expect(200);
    await e
      .post(detail + "/payments")
      .send(collect)
      .expect(200);
    await e
      .post(detail + "/payments")
      .send({ ...collect, requestId: crypto.randomUUID() })
      .expect(409);
    expect((await a.get(detail).expect(200)).body.data.status).toBe("Paid");
    expect((await outstanding()).count).toBe(0);
    expect(await byStatus("paid")).toBe(1);
    expect(await byStatus("partial")).toBe(0);
    expect((await a.get(path + "?q=buyer")).body.data.count).toBe(1);
    const pdf = await a.get(detail + "/pdf").expect(200);
    expect(pdf.body.toString("ascii", 0, 4)).toBe("%PDF");
    const credit = () =>
      a.post(path).send({
        ...input,
        method: "CREDIT",
        paid: "0",
        requestId: crypto.randomUUID(),
        lines: [line, { ...line, productId: two }],
      });
    const concurrent = await Promise.all([credit(), credit()]);
    expect(concurrent.map((r) => r.status).sort()).toEqual([201, 409]);
    const stock = async (id: string) =>
      (await db.product.findUniqueOrThrow({ where: { id } })).stock.toFixed();
    expect(await stock(one)).toBe("0");
    expect(await stock(two)).toBe("0.5");
    await a.post(products + "/" + one + "/archive").expect(200);
    await e
      .post(detail + "/cancel")
      .send({ reason: "Return" })
      .expect(403);
    const cancel = () => a.post(detail + "/cancel").send({ reason: "Return" });
    const reversed = await Promise.all([cancel(), cancel()]);
    expect(reversed.map((r) => r.status).sort()).toEqual([200, 409]);
    const record = (await a.get(detail)).body.data;
    expect(record.status).toBe("Cancelled");
    expect(await byStatus("cancelled")).toBe(1);
    expect(await byStatus("credit")).toBe(1);
    expect(await byStatus("paid")).toBe(0);
    expect((await outstanding()).count).toBe(1);
    expect((await outstanding()).rows[0].status).toBe("Credit");
    expect(
      (await a.get(path + "?scope=named&q=buyer").expect(200)).body.data.count,
    ).toBe(2);
    expect(record.payments).toHaveLength(4);
    const amounts = record.payments
      .map((p: { amount: string }) => p.amount)
      .sort();
    expect(amounts).toEqual(["-1.00", "-4.28", "1.00", "4.28"]);
    const summary = (await a.get(base + "/analytics?period=day").expect(200))
      .body.data;
    expect(summary).toMatchObject({
      credit: "10.56",
      summary: {
        revenue: "10.00",
        discount: "0.02",
        cost: "5.00",
        gross: "5.00",
      },
    });
    expect(record.due).toBe("0.00");
    expect(await stock(one)).toBe("0.5");
    expect(await db.stockMovement.count({ where: { productId: one } })).toBe(4);
    await a
      .post(detail + "/payments")
      .send(collect)
      .expect(409);
  } finally {
    await db.$disconnect();
  }
}, 30000);
