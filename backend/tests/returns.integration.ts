import { database } from "../src/database.js";
import { it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
it("settles returns, exchanges and approvals within a business", async () => {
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

    const path = (id: string) => sales + "/" + id;
    const stock = async () =>
      (
        await db.product.findUniqueOrThrow({ where: { id: productId } })
      ).stock.toFixed(3);
    const bill = async (id: string) =>
      (await a.get(path(id)).expect(200)).body.data;
    const line = { productId, good: "0.4", damaged: "0.1" };
    const draft = {
      items: [line],
      reason: "Pack damaged",
      method: "UPI",
      replacements: [],
    };
    const prepare = async (id: string, data: object = draft) => {
      const r = await m
        .post(path(id) + "/returns/preview")
        .send(data)
        .expect(200);
      return { ...data, quote: r.body.data.quote, requestId: uuid() };
    };
    const post = (id: string, payload: object) =>
      m.post(path(id) + "/returns").send(payload);
    const p = await prepare(id);
    await e
      .post(path(id) + "/returns")
      .send(p)
      .expect(403);
    await a
      .post(path(id).replace(businessId, other) + "/returns")
      .send(p)
      .expect(404);
    await post(id, p).expect(200);
    await post(id, p).expect(200);
    expect(await stock()).toBe("4.400");
    expect(await bill(id)).toMatchObject({
      due: "10.00",
      originalTotal: "20.00",
    });
    await a
      .post(path(id) + "/cancel")
      .send({ reason: "duplicate" })
      .expect(409);
    const p2 = await prepare(id);
    expect(
      (
        await Promise.all([
          post(id, p2),
          post(id, { ...p2, requestId: uuid() }),
        ])
      )
        .map((r) => r.status)
        .sort(),
    ).toEqual([200, 409]);
    const collect = customers + "/" + customerId + "/collections";
    await a
      .post(collect)
      .send({ requestId: uuid(), method: "CASH", amount: "7" })
      .expect(200);
    const issue = async (input: object) =>
      (
        await e
          .post(sales)
          .send({ ...sale, customerId, requestId: uuid(), ...input })
          .expect(201)
      ).body.data.id;
    const paid = await issue({ paid: "13", method: "CARD" });
    await m
      .post(collect)
      .send({ requestId: uuid(), method: "STORE_CREDIT", amount: "7" })
      .expect(200);
    const exchange = {
      ...draft,
      items: [{ ...line, good: "1", damaged: "0" }],
      replacements: sale.lines,
    };
    const note = (await post(paid, await prepare(paid, exchange)).expect(200))
      .body.data;
    expect((await bill(paid)).notes[0]).toMatchObject({
      restored: "7.00",
      applied: "13.00",
      collected: "7.00",
    });
    expect(await bill(note.replacementId)).toMatchObject({
      paid: "20.00",
      due: "0.00",
    });
    expect(
      (await a.get(customers + "/" + customerId + "/ledger")).body.data,
    ).toMatchObject({ balance: "0.00", storeCredit: "7.00" });
    const cash = await issue({
      method: "CASH",
      paid: "20.99",
      lines: [{ ...sale.lines[0], discount: "0.01", taxRate: "5" }],
    });
    for (const good of ["0.333", "0.333", "0.334"]) {
      const part = await prepare(cash, {
        ...draft,
        items: [{ productId, good, damaged: "0" }],
      });
      await post(cash, part).expect(200);
    }
    expect(await bill(cash)).toMatchObject({
      total: "0.00",
      paid: "0.00",
      due: "0.00",
    });
    await a.get(path(cash) + "/pdf").expect(200);
    const cancel = await issue({});
    const cancellation = (
      await e
        .post(path(cancel) + "/cancellations")
        .send({ reason: "Error" })
        .expect(201)
    ).body.data;
    const review = path(cancel) + "/cancellations/" + cancellation.id;
    await e.post(review).send({ status: "APPROVED" }).expect(403);
    await a
      .post(path(cancel) + "/cancel")
      .send({ reason: "Skip" })
      .expect(409);
    await m.post(review).send({ status: "APPROVED" }).expect(200);
    await a.post(review).send({ status: "REJECTED" }).expect(409);
    expect((await bill(cancel)).status).toBe("Cancelled");
    const pending = await issue({});
    const reqPath = path(pending) + "/cancellations";
    const own = (await m.post(reqPath).send({ reason: "check" }).expect(201))
      .body.data;
    await m
      .post(reqPath + "/" + own.id)
      .send({ status: "APPROVED" })
      .expect(409);
    await a
      .post(reqPath + "/" + own.id)
      .send({ status: "REJECTED" })
      .expect(200);
    const stale = await prepare(pending);
    await a
      .post(path(pending) + "/payments")
      .send({ requestId: uuid(), amount: "5", method: "UPI" })
      .expect(200);
    const before = await stock();
    await post(pending, stale).expect(409);
    expect(await stock()).toBe(before);
    const stats = (await a.get(root + "/analytics").expect(200)).body.data;
    expect(stats.summary).toMatchObject({
      revenue: "40.00",
      cost: "15.40",
      gross: "24.60",
    });
    expect(stats.credit).toBe("15.00");
    expect(
      (await a.get(sales + "?scope=returns").expect(200)).body.data.count,
    ).toBe(3);
    const failed = await prepare(pending, {
      ...draft,
      replacements: [
        { ...sale.lines[0], quantity: "1", taxRate: "5", discount: "0.01" },
      ],
    });
    const old = await db.product.findUniqueOrThrow({
      where: { id: productId },
    });
    await db.product.update({
      where: { id: productId },
      data: { sellingPrice: "23" },
    });
    await post(pending, failed).expect(409);
    expect(await stock()).toBe(before);
    await db.product.update({
      where: { id: productId },
      data: { sellingPrice: old.sellingPrice },
    });
    const success = (await post(pending, failed).expect(200)).body.data;
    expect((await bill(success.replacementId)).total).toBe("20.99");
    const month = new Date()
      .toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" })
      .slice(0, 7);
    const books = (await m.get(root + "/accounting?month=" + month).expect(200))
      .body.data.report;
    expect(books.exchange).toBe("0.00");
    expect(books.advance).toBe("7.00");
    expect(books.ar).toBe("5.00");
    expect(books.net).toBe(
      (await a.get(root + "/analytics").expect(200)).body.data.summary
        .operating,
    );
  } finally {
    await db.$disconnect();
  }
}, 30000);
