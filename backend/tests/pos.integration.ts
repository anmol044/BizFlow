import { database } from "../src/database.js";
import { it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
it("keeps holds private, atomically reconciles split checkout, retries and reversals", async () => {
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
    const branding = {
      receiptTagline: "Fresh every day",
      receiptFooter: "Visit again",
      phone: "9876543210",
      gstin: "27ABCDE1234F1Z5",
    };
    await e.patch(base).send(branding).expect(403);
    await a
      .patch(base)
      .send({ ...branding, receiptFooter: "A".repeat(181) })
      .expect(400);
    await a.patch(base).send(branding).expect(200);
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

    const productId = await product("counter");
    const customerId = (
      await db.customer.create({ data: { businessId: shop.id, name: "Buyer" } })
    ).id;
    const holds = path + "/parked",
      requestId = crypto.randomUUID();
    const body = {
      requestId,
      customerId,
      lines: [{ productId, price: "10.01", quantity: "1" }],
    };
    const url = holds + "/" + requestId;
    const stock = async () =>
      (
        await db.product.findUniqueOrThrow({ where: { id: productId } })
      ).stock.toFixed();
    await e.post(holds).send(body).expect(201);
    expect(await stock()).toBe("1");
    expect((await a.get(holds).expect(200)).body.data).toHaveLength(0);
    await a.get(url).expect(404);
    await client(other.id).get(url).expect(404);
    await a.delete(url).send({ revision: 1 }).expect(404);
    const secondShop = (
      await e.post("/api/v1/businesses").send({ name: "Second" }).expect(201)
    ).body.data;
    await e
      .get(
        "/api/v1/businesses/" + secondShop.id + "/invoices/parked/" + requestId,
      )
      .expect(404);
    await db.product.update({
      where: { id: productId },
      data: { sellingPrice: "11" },
    });
    const changed = (await e.get(url).expect(200)).body.data.lines[0];
    expect(changed.priceChanged).toBe(true);
    expect(changed.product.sellingPrice).toBe("11");
    await e
      .post(path)
      .send({
        ...body,
        revision: 1,
        tender: { cash: "11", upi: "0", card: "0" },
      })
      .expect(409);
    await db.product.update({
      where: { id: productId },
      data: { sellingPrice: "10.01" },
    });
    const resume = (await e.get(url).expect(200)).body.data;
    expect(resume.lines[0].product).not.toHaveProperty("purchasePrice");
    expect(resume.revision).toBe(1);
    await e
      .post(holds)
      .send({ ...body, revision: 1 })
      .expect(201);
    await e
      .post(holds)
      .send({ ...body, revision: 1 })
      .expect(404);
    const split = {
      ...body,
      revision: 2,
      tender: { cash: "10", upi: "3.50", card: "1.51" },
    };
    await a.post(path).send(split).expect(409);
    await e
      .post(path)
      .send({ ...split, revision: 1 })
      .expect(409);
    await e
      .post(path)
      .send({ ...split, tender: { cash: "0", upi: "11", card: "0" } })
      .expect(409);
    await e
      .post(path)
      .send({
        ...split,
        tender: { cash: "0", upi: "0", card: "0" },
        customerId: undefined,
      })
      .expect(409);
    await e
      .post(path)
      .send({ ...split, paid: "10.01" })
      .expect(400);
    await e.get(url).expect(200);
    expect(await stock()).toBe("1");
    const [first, retry] = await Promise.all(
      [1, 2].map(() => e.post(path).send(split).expect(201)),
    );
    const invoice = first.body.data;
    expect(invoice.id).toBe(retry.body.data.id);
    expect(invoice).toMatchObject({
      paid: "10.01",
      due: "0.00",
      cashTendered: "10.00",
      cashChange: "5.00",
    });
    expect(invoice.payments).toHaveLength(3);
    expect(invoice).toMatchObject({
      sellerPhone: branding.phone,
      sellerGstin: branding.gstin,
      receiptTagline: branding.receiptTagline,
      receiptFooter: branding.receiptFooter,
      amountWords: "Rupees Ten and One Paisa Only",
    });
    await a
      .patch(base)
      .send({ receiptFooter: "Changed", phone: null })
      .expect(200);
    const receipt = path + "/" + invoice.id;
    expect((await e.get(receipt).expect(200)).body.data).toMatchObject({
      sellerPhone: branding.phone,
      receiptFooter: "Visit again",
    });
    for (const size of ["58", "80", "A4"]) {
      const url = receipt + "/pdf?format=" + size;
      await client(other.id).get(url).expect(404);
      const result = await e.get(url).expect(200);
      expect(result.headers["content-type"]).toContain("application/pdf");
      const width = Number(
        result.body
          .toString("latin1")
          .match(/\/MediaBox\s*\[0 0 ([0-9.]+)/)?.[1],
      );
      expect(width).toBeCloseTo(
        size === "A4" ? 595.28 : (Number(size) * 72) / 25.4,
        1,
      );
    }
    await e.get(receipt + "/pdf?format=invalid").expect(400);
    const pdf = await e.get(path + "/" + invoice.id + "/pdf").expect(200);
    expect(pdf.body.toString("ascii", 0, 4)).toBe("%PDF");
    await db.customer.update({
      where: { id: customerId },
      data: { archivedAt: new Date() },
    });
    expect((await e.post(path).send(split).expect(201)).body.data.id).toBe(
      invoice.id,
    );
    await db.customer.update({
      where: { id: customerId },
      data: { archivedAt: null },
    });
    expect(invoice.payments).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ method: "CASH", amount: "5.00" }),
        expect.objectContaining({ method: "UPI", amount: "3.50" }),
        expect.objectContaining({ method: "CARD", amount: "1.51" }),
      ]),
    );
    expect(await stock()).toBe("0");
    await e.get(url).expect(404);
    await e
      .post(path)
      .send({ ...split, tender: { ...split.tender, cash: "20" } })
      .expect(409);
    const cancelled = (
      await a
        .post(path + "/" + invoice.id + "/cancel")
        .send({ reason: "Return" })
        .expect(200)
    ).body.data;
    expect(cancelled.payments).toHaveLength(6);
    expect(cancelled.paid).toBe("0.00");
    expect(await stock()).toBe("1");
    const again = { ...body, requestId: crypto.randomUUID() };
    await e.post(holds).send(again).expect(201);
    await e
      .delete(holds + "/" + again.requestId)
      .send({ revision: 1 })
      .expect(200);
    await e
      .post(path)
      .send({ ...split, requestId: again.requestId, revision: 1 })
      .expect(409);
    const partial = (
      await e
        .post(path)
        .send({
          ...body,
          requestId: crypto.randomUUID(),
          tender: { cash: "2", upi: "1", card: "2.01" },
        })
        .expect(201)
    ).body.data;
    expect(partial).toMatchObject({ due: "5.00", paid: "5.01", customerId });
  } finally {
    await db.$disconnect();
  }
}, 30000);
