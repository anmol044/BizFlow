import { database } from "../src/database.js";
import { it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
it("posts customer and supplier accounts atomically", async () => {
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

    const path = customers + "/" + customerId + "/collections",
      ledger = async () =>
        (await m.get(customers + "/" + customerId + "/ledger").expect(200)).body
          .data;
    const issue = async () =>
      (
        await e
          .post(sales)
          .send({ ...sale, customerId, requestId: uuid() })
          .expect(201)
      ).body.data.id;
    const next = await issue();
    const input = { amount: "25.01", method: "UPI", requestId: uuid() };
    await e.post(path).send(input).expect(403);
    await a.post(path.replace(businessId, other)).send(input).expect(404);
    await m
      .post(path)
      .send({ ...input, amount: "0.001" })
      .expect(400);
    const batch = (await m.post(path).send(input).expect(200)).body.data;
    expect(batch.allocations.map((x: { saleId: string }) => x.saleId)).toEqual([
      id,
      next,
    ]);
    await m.post(path).send(input).expect(200);
    await m.post(path.replace(customerId, second)).send(input).expect(409);
    expect((await ledger()).balance).toBe("14.99");
    await m
      .post(path)
      .send({ ...input, requestId: uuid(), amount: "25" })
      .expect(200);
    expect((await ledger()).storeCredit).toBe("10.01");
    const third = await issue();
    const apply = () =>
      m
        .post(path)
        .send({ method: "STORE_CREDIT", amount: "10.01", requestId: uuid() });
    expect(
      (await Promise.all([apply(), apply()])).map((x) => x.status).sort(),
    ).toEqual([200, 409]);
    expect((await ledger()).balance).toBe("9.99");
    await a
      .post(sales + "/" + third + "/cancel")
      .send({ reason: "Returned" })
      .expect(200);
    expect(await ledger()).toMatchObject({
      balance: "0.00",
      storeCredit: "10.01",
    });
    await apply().expect(409);
    const supplierId = (
      await m
        .post(base + "/suppliers")
        .send({ name: "Leaf", leadDays: 3 })
        .expect(201)
    ).body.data.id;

    const payable = base + "/suppliers/" + supplierId + "/ledger";
    const order = {
      supplierId,
      reference: "P1",
      items: [{ productId, quantity: "2", unitCost: "10" }],
      receipt: {
        invoice: "INV1",
        invoiceDate: "2026-12-01",
        freight: "1.01",
        payment: { upi: "2", cash: "3" },
      },
    };
    await a
      .post(orders)
      .send({
        ...order,
        receipt: { ...order.receipt, payment: { cash: "22" } },
      })
      .expect(409);
    expect(await db.purchase.count({ where: { businessId } })).toBe(0);
    const purchase = (await m.post(orders).send(order).expect(201)).body.data;
    expect(
      (
        await db.product.findUniqueOrThrow({ where: { id: productId } })
      ).purchasePrice.toFixed(2),
    ).toBe("10.51");
    await e.get(payable).expect(403);
    await a.get(payable.replace(businessId, other)).expect(404);
    const read = async () => (await a.get(payable).expect(200)).body.data;
    expect((await read()).balance).toBe("16.01");
    const pay = orders + "/" + purchase.id + "/payments",
      part = { requestId: uuid(), card: "5", upi: "1.01" };
    await e.post(pay).send(part).expect(403);
    await m.post(pay).send(part).expect(200);
    await m.post(pay).send(part).expect(200);
    await m
      .post(pay)
      .send({ ...part, cash: "1" })
      .expect(409);
    const finish = () => a.post(pay).send({ requestId: uuid(), cash: "10" });
    expect(
      (await Promise.all([finish(), finish()])).map((x) => x.status).sort(),
    ).toEqual([200, 409]);
    const legacy = await db.purchase.create({
      data: {
        businessId,
        supplierId,
        reference: "OLD",
        invoice: "OLD",
        total: "500",
        receivedAt: new Date(),
        invoiceDate: new Date(),
      },
    });
    await a
      .post(orders + "/" + legacy.id + "/payments")
      .send({ requestId: uuid(), cash: "1" })
      .expect(409);
    expect((await read()).balance).toBe("0.00");
  } finally {
    await db.$disconnect();
  }
}, 30000);
