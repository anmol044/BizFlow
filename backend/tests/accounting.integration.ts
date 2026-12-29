import { database } from "../src/database.js";
import { it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
it("reconciles live source records, journals and frozen accounting months", async () => {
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

    const path = root + "/accounting",
      date = new Date().toLocaleDateString("sv-SE", {
        timeZone: "Asia/Kolkata",
      }),
      month = date.slice(0, 7);
    const read = async () =>
      (await m.get(path + "?month=" + month).expect(200)).body.data;
    await e.get(path + "?month=" + month).expect(403);
    await m
      .get(path.replace(businessId, other) + "?month=" + month)
      .expect(404);
    expect(
      (await a.get(path.replace(businessId, other) + "?month=" + month)).body
        .data.report.net,
    ).toBe("0.00");
    expect((await read()).report).toMatchObject({
      net: "13.00",
      ar: "20.00",
      inventory: "-7.00",
    });
    const post = path + "/journal",
      opening = {
        date,
        requestId: uuid(),
        memo: "Stock brought forward",
        kind: "OPENING",
        lines: [
          { account: "STOCK", amount: "35", side: "DEBIT" },
          { account: "CAPITAL", amount: "35", side: "CREDIT" },
        ],
      };
    await m.post(post).send(opening).expect(403);
    await a
      .post(post)
      .send({
        ...opening,
        lines: [opening.lines[0], { ...opening.lines[1], amount: "30" }],
      })
      .expect(409);
    await a.post(post).send(opening).expect(201);
    await a.post(post).send(opening).expect(409);
    const capital = {
      date,
      requestId: uuid(),
      memo: "Owner",
      kind: "CAPITAL",
      amount: "50",
      account: "CASH",
    };
    const added = (await a.post(post).send(capital).expect(201)).body.data;
    const reverse = {
      requestId: uuid(),
      date,
      memo: "Correction",
      kind: "REVERSAL",
      reversalOf: added.id,
    };
    await a.post(post.replace(businessId, other)).send(reverse).expect(404);
    await a.post(post).send(reverse).expect(201);
    await a
      .post(post)
      .send({ ...reverse, requestId: uuid() })
      .expect(409);
    await m
      .post(customers + "/" + customerId + "/collections")
      .send({ requestId: uuid(), amount: "24", method: "UPI" })
      .expect(200);
    expect((await read()).report).toMatchObject({
      cash: "24.00",
      advance: "4.00",
      ar: "0.00",
      inventory: "28.00",
    });
    await a
      .post(sales + "/" + id + "/cancel")
      .send({ reason: "Correction" })
      .expect(200);
    const supplierId = (
      await m
        .post(base + "/suppliers")
        .send({ name: "Leaf" })
        .expect(201)
    ).body.data.id;
    await m
      .post(orders)
      .send({
        supplierId,
        reference: "P",
        items: [{ productId, quantity: "1", unitCost: "7" }],
        receipt: {
          invoice: "A",
          invoiceDate: date,
          payment: { cash: "1", upi: "2" },
        },
      })
      .expect(201);
    const current = await read();
    expect(current.report).toMatchObject({
      cash: "1.00",
      net: "0.00",
      ap: "4.00",
      inventory: "42.00",
      warnings: [],
    });
    // A product cost edit changes the reviewed inventory valuation without
    // creating a movement or a journal.
    const reprice = async (purchasePrice: string) =>
      a
        .patch(root + "/inventory/products/" + productId)
        .send({
          name: "Tea",
          sku: "TEA",
          barcode: "",
          category: "Tea",
          minimum: "1",
          sellingPrice: "20",
          purchasePrice,
        })
        .expect(200);
    await reprice("8");
    const updated = await read();
    expect(updated.report.stockRows[0][4]).toBe("48.00");
    expect(updated.digest).not.toBe(current.digest);
    await reprice("7");
    const close = {
      action: "CLOSE",
      month,
      reason: "Verified",
      version: current.version,
      digest: current.digest,
    };
    await a
      .post(path + "/period")
      .send({ ...close, digest: updated.digest })
      .expect(409);
    await m
      .post(path + "/period")
      .send(close)
      .expect(403);
    await a
      .post(path + "/period")
      .send(close)
      .expect(200);
    await a
      .post(path + "/period")
      .send(close)
      .expect(409);
    await a
      .post(post)
      .send({ ...capital, requestId: uuid() })
      .expect(409);
    expect((await read()).changed).toBe(false);
    await reprice("8");
    const changedCost = await read();
    expect(changedCost.changed).toBe(true);
    expect(changedCost.report.stockRows[0][4]).toBe("42.00");
    await reprice("7");
    expect((await read()).changed).toBe(false);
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
    expect(frozen).toMatchObject({
      closed: true,
      changed: true,
      report: { net: "0.00", cash: "1.00" },
    });
    await a
      .post(path + "/period")
      .send({
        ...close,
        version: frozen.version,
        digest: frozen.digest,
        action: "REOPEN",
      })
      .expect(200);
    expect((await read()).report.net).toBe("-0.01");
  } finally {
    await db.$disconnect();
  }
}, 30000);
