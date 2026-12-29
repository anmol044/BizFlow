import { database } from "../src/database.js";
import { it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
it("guards costs, serializes withdrawals and rolls back invalid batches", async () => {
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
      manager = await user(),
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
      m = client(manager.id),
      e = client(employee.id);
    const shop = (
      await a.post("/api/v1/businesses").send({ name: "Test" }).expect(201)
    ).body.data;
    await db.businessMember.createMany({
      data: [
        { businessId: shop.id, userId: manager.id, role: "MANAGER" },
        { businessId: shop.id, userId: employee.id, role: "EMPLOYEE" },
      ],
    });
    const base = "/api/v1/businesses/" + shop.id + "/inventory",
      path = base + "/products";
    const fields = {
      name: "Rice",
      sku: "r1",
      barcode: "0004",
      purchasePrice: "10.01",
      sellingPrice: "12.05",
      category: "Grains",
      minimum: "1.5",
    };
    const row = { ...fields, unit: "kg", stock: "2.001" };
    await e.post(path).send(row).expect(403);
    await client(other.id).post(path).send(row).expect(404);
    for (const bad of [
      { stock: "-1" },
      { stock: "2.0001" },
      { purchasePrice: "1.999" },
      { sellingPrice: 1.3 },
    ])
      await a
        .post(path)
        .send({ ...row, ...bad })
        .expect(400);
    const product = (await m.post(path).send(row).expect(201)).body.data;
    const item = path + "/" + product.id;
    await a.post(item + "/archive").expect(409);
    await a
      .patch(item)
      .send({ ...fields, stock: "10" })
      .expect(400);
    await m
      .patch(item)
      .send({ ...fields, name: "Brown Rice" })
      .expect(200);
    const visible = (await e.get(path).expect(200)).body.data.items[0];
    expect(visible).not.toHaveProperty("purchasePrice");
    expect(visible.sellingPrice).toBe("12.05");
    expect((await a.get(path)).body.data.items[0].purchasePrice).toBe("10.01");
    await e.get(item + "/history").expect(403);
    await e
      .post(item + "/adjust")
      .send({ delta: "1", reason: "test" })
      .expect(403);
    const withdraw = () =>
      m.post(item + "/adjust").send({ delta: "-1.001", reason: "Correction" });
    const results = await Promise.all([withdraw(), withdraw()]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const low = (await a.get(path + "?status=low").expect(200)).body.data;
    expect(low.lowCount).toBe(1);
    expect(low.items[0].stock).toBe("1");
    await a
      .post(item + "/adjust")
      .send({ delta: "-1", reason: "Damaged" })
      .expect(201);
    expect((await e.get(path + "?status=out")).body.data.outCount).toBe(1);
    await a.post(item + "/archive").expect(200);
    await a
      .post(item + "/adjust")
      .send({ delta: "1", reason: "Invalid" })
      .expect(409);
    expect(
      (await m.get(item + "/history").expect(200)).body.data.map(
        (x: { balance: string }) => x.balance,
      ),
    ).toEqual(["0", "1", "2.001"]);
    const next = { ...row, sku: "B", barcode: "" };
    await a
      .post(base + "/import")
      .send([next, row])
      .expect(409);
    expect((await a.get(path)).body.data.total).toBe(0);
    await m
      .post(base + "/import")
      .send([next, { ...next, sku: "C" }])
      .expect(201);
    expect((await e.get(path)).body.data.total).toBe(2);
    const cat = (
      await a
        .post(base + "/categories")
        .send({ name: "Drinks" })
        .expect(201)
    ).body.data;
    await m
      .patch(base + "/categories/" + cat.id)
      .send({ name: "Juices" })
      .expect(200);

    const pack = {
      ...row,
      kind: "PACKAGED",
      unit: "pack",
      packLabel: "500 g",
      minimum: "1",
      stock: "4",
      barcode: "00123",
      sku: "pk1",
      mrp: "15",
      gstRate: "5",
      gstInclusive: false,
    };
    for (const invalid of [
      { stock: "1.5" },
      { minimum: "0.001" },
      { packLabel: "" },
      { unit: "kg" },
      { gstRate: "101" },
      { mrp: "-1" },
    ]) {
      await m
        .post(path)
        .send({ ...pack, ...invalid })
        .expect(400);
    }
    const packed = (await m.post(path).send(pack).expect(201)).body.data;
    const lookup = path + "?barcode=00123";
    const found = (await e.get(lookup).expect(200)).body.data.items;
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      kind: "PACKAGED",
      unit: "pack",
      packLabel: "500 g",
      gstRate: "5",
      gstInclusive: false,
      mrp: "15",
    });
    expect(found[0].purchasePrice).toBeUndefined();
    expect((await e.get(path + "?barcode=123")).body.data.total).toBe(0);
    await client(other.id).get(lookup).expect(404);
    await m
      .post(path + "/" + packed.id + "/adjust")
      .send({ delta: "-0.5", reason: "Bad" })
      .expect(400);
    await m
      .patch(path + "/" + packed.id)
      .send({ ...fields, sku: "pk1", barcode: "00123" })
      .expect(400);
    const root = "/api/v1/businesses/" + shop.id;
    const supplier = await db.supplier.create({
      data: { businessId: shop.id, name: "Supplier" },
    });
    const order = {
      supplierId: supplier.id,
      reference: "PK1",
      items: [{ productId: packed.id, quantity: "0.25", unitCost: "1" }],
    };
    await a
      .post(root + "/operations/purchases")
      .send(order)
      .expect(400);
    const sale = {
      customer: "Test",
      method: "CASH",
      paid: "12.05",
      requestId: crypto.randomUUID(),
      lines: [{ productId: packed.id, quantity: "0.5", price: "12.05" }],
    };
    await e
      .post(root + "/invoices")
      .send({ ...sale, paid: "6.03" })
      .expect(409);
    await e
      .post(root + "/invoices")
      .send({ ...sale, lines: [{ ...sale.lines[0], quantity: "1" }] })
      .expect(201);
    expect((await e.get(lookup)).body.data.items[0].stock).toBe("3");
    const loose = { ...row, kind: "LOOSE", barcode: "009", sku: "loose" };
    await m
      .post(path)
      .send({ ...loose, unit: "g" })
      .expect(400);
    const rice = (await m.post(path).send(loose).expect(201)).body.data;
    await m
      .post(path + "/" + rice.id + "/adjust")
      .send({ delta: "-0.001", reason: "Weighing" })
      .expect(201);
    expect((await e.get(path + "?barcode=009")).body.data.items[0].stock).toBe(
      "2",
    );
  } finally {
    await db.$disconnect();
  }
}, 30000);
