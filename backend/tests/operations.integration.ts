import { database } from "../src/database.js";
import { it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
it("isolates profiles, reconciles collections and receives an order exactly once", async () => {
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
      expenses = base + "/expenses",
      sales = root + "/invoices";
    const profile = async () =>
      (await e.post(customers).send({ name: "Jay" }).expect(201)).body.data.id;
    const customerId = await profile(),
      second = await profile();
    await e.get(base + "/suppliers").expect(403);
    await e.get(expenses).expect(403);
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
    const sale = {
      customer: "Jay",
      method: "CREDIT",
      paid: "0",
      lines: [{ productId, quantity: "1", price: "20" }],
    };
    const id = (
      await e
        .post(sales)
        .send({ ...sale, customerId, requestId: uuid() })
        .expect(201)
    ).body.data.id;
    // Simulate an older unlinked credit invoice for the matching workflow.
    await db.sale.update({ where: { id }, data: { customerId: null } });
    const ledger = async (cid = customerId) =>
      (await m.get(customers + "/" + cid + "/ledger").expect(200)).body.data;
    expect((await ledger()).balance).toBe("0.00");
    await m
      .post(base + "/match/" + id)
      .send({ customerId, dueDate: "2020-01-01" })
      .expect(200);
    await a
      .post(base + "/match/" + id)
      .send({ customerId: second, dueDate: null })
      .expect(404);
    await e
      .post(sales + "/" + id + "/payments")
      .send({ requestId: uuid(), amount: "5.05", method: "UPI" })
      .expect(200);
    expect((await e.get(sales + "?scope=overdue")).body.data.count).toBe(1);
    expect((await ledger()).overdue).toBe("14.95");
    const dashboard = async () =>
      (await e.get(root + "/activity").expect(200)).body.data;
    expect((await dashboard()).overdue).toBe(1);
    expect((await ledger(second)).balance).toBe("0.00");
    await a
      .post(sales + "/" + id + "/cancel")
      .send({ reason: "Returned" })
      .expect(200);
    expect((await ledger()).balance).toBe("0.00");
    expect((await a.get(sales + "?scope=overdue")).body.data.count).toBe(0);
    expect((await ledger()).entries).toHaveLength(4);
    expect((await dashboard()).outstanding).toBe(0);
    expect(
      (await dashboard()).trend.some(
        (day: { cancelled: number }) => day.cancelled === 1,
      ),
    ).toBe(true);
    const supplierId = (
      await m
        .post(base + "/suppliers")
        .send({ name: "Leaf", leadDays: 3 })
        .expect(201)
    ).body.data.id;
    const order = {
      supplierId,
      reference: "PO-1",
      items: [{ productId, quantity: "1.125", unitCost: "8.04" }],
    };
    const purchase = (await m.post(orders).send(order).expect(201)).body.data;
    expect(purchase.total).toBe("9.05");
    const receive = () =>
      m
        .post(orders + "/" + purchase.id + "/receive")
        .send({ invoice: "SUP-1", invoiceDate: "2026-12-01" });
    expect(
      (await Promise.all([receive(), receive()])).map((r) => r.status).sort(),
    ).toEqual([200, 409]);
    expect(
      (await m.get(orders + "?q=sup-1&supplierId=" + supplierId).expect(200))
        .body.data.count,
    ).toBe(1);
    expect((await m.get(orders + "?q=po-1").expect(200)).body.data.count).toBe(
      1,
    );
    expect((await m.get(orders + "?q=%25").expect(200)).body.data.count).toBe(
      0,
    );
    await e.get(orders + "?q=sup-1").expect(403);
    const otherSupplier = await db.supplier.create({
      data: { businessId: other, name: "Other" },
    });
    await db.purchase.create({
      data: {
        businessId: other,
        supplierId: otherSupplier.id,
        reference: "OTHER",
        invoiceDate: new Date("2026-12-01"),
        receivedAt: new Date(),
        invoice: "SUP-1",
        total: "0",
      },
    });
    const isolated = (
      await a
        .get("/api/v1/businesses/" + other + "/operations/purchases?q=SUP-1")
        .expect(200)
    ).body.data;
    expect(isolated.count).toBe(1);
    expect(isolated.orders[0].reference).toBe("OTHER");
    expect(
      (await m.get(orders + "?q=SUP-1&supplierId=" + otherSupplier.id)).body
        .data.count,
    ).toBe(0);
    const p = await db.product.findUniqueOrThrow({ where: { id: productId } });
    expect(p.stock.toFixed(3)).toBe("6.125");
    expect(p.purchasePrice.toFixed(2)).toBe("8.04");
    const next = (
      await e
        .post(sales)
        .send({ ...sale, customerId, requestId: uuid() })
        .expect(201)
    ).body.data.id;
    expect((await ledger()).balance).toBe("20.00");
    for (const [saleId, cost] of [
      [id, "7.00"],
      [next, "8.04"],
    ])
      expect(
        (
          await db.saleItem.findFirstOrThrow({ where: { saleId } })
        ).cost.toFixed(2),
      ).toBe(cost);
    const expense = {
      category: "Rent",
      amount: "15.99",
      date: "2026-12-31",
      description: "Store",
      method: "BANK",
      requestId: uuid(),
    };
    await m.post(expenses).send(expense).expect(201);
    await m.post(expenses).send(expense).expect(409);
    await m
      .post(expenses)
      .send({ ...expense, date: "2027-01-01", requestId: uuid() })
      .expect(201);
    const report = (await a.get(expenses + "?month=2026-12").expect(200)).body
      .data;
    expect(report.total).toBe("15.99");
    expect(report.count).toBe(1);
    await db.product.update({
      where: { id: productId },
      data: { purchasePrice: "10", createdAt: new Date("2020-01-01") },
    });
    const url = root + "/analytics";
    await e.get(url).expect(403);
    await m.get("/api/v1/businesses/" + other + "/analytics").expect(404);
    for (const bad of ["101", "", "0x10", "%20", "1e1", "-1", "1&margin=2"])
      await a.get(url + "?margin=" + bad).expect(400);
    await a.get(url + "?margin=0").expect(200);
    await a.get(url + "?margin=15.5").expect(200);
    await e.get(customers + "/" + customerId + "/ledger").expect(403);
    const foreign = "/api/v1/businesses/" + other;
    await a
      .get(foreign + "/operations/customers/" + customerId + "/ledger")
      .expect(404);
    await a.get(foreign + "/invoices/" + next).expect(404);
    await a
      .post(foreign + "/invoices")
      .send({ ...sale, requestId: uuid() })
      .expect(409);
    expect(await db.sale.count({ where: { businessId: other } })).toBe(0);
    const data = (await m.get(url + "?period=day&margin=65").expect(200)).body
      .data;
    expect(data).toMatchObject({
      credit: "20.00",
      valuation: "51.25",
      summary: { revenue: "20.00", gross: "11.96", cost: "8.04" },
    });
    expect(data.series[0].gross).toBe("11.96");
    expect(data.forecasts[0]).toMatchObject({ lead: 3, sold: "1" });
    expect(
      data.notes.some((n: { reason: string }) =>
        n.reason.includes("Low margin"),
      ),
    ).toBe(true);
    expect(
      (await a.get("/api/v1/businesses/" + other + "/analytics").expect(200))
        .body.data.health,
    ).toBeNull();
  } finally {
    await db.$disconnect();
  }
}, 30000);
