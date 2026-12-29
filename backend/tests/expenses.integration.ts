import sharp from "sharp";
import { database } from "../src/database.js";
import { it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
it("isolates expense requests, receipts, schedules and profit", async () => {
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
      path = base + "/expenses",
      personal = base + "/expense-requests";
    const today = new Date().toLocaleDateString("sv-SE", {
      timeZone: "Asia/Kolkata",
    });
    const month = "?month=" + today.slice(0, 7);
    const receipt = (
      await sharp({
        create: { width: 6, height: 6, channels: 3, background: "white" },
      })
        .png()
        .toBuffer()
    ).toString("base64");
    const form = {
      requestId: uuid(),
      category: "Utilities",
      subcategory: "Phone",
      description: "Office_%",
      date: today,
      method: "UPI",
      amount: "90.99",
      receipt,
    };
    await e.post(path).send(form).expect(403);
    await e
      .post(personal)
      .send({ ...form, status: "POSTED" })
      .expect(400);
    await e
      .post(personal)
      .send({ ...form, receipt: "YWJj" })
      .expect(400);
    await e
      .post(personal)
      .send({ ...form, cadence: "WEEKLY" })
      .expect(403);
    const row = (await e.post(personal).send(form).expect(201)).body.data;
    expect(row).toMatchObject({ status: "PENDING", hasReceipt: true });
    expect(row.receipt).toBeUndefined();
    const img = "/" + row.id + "/receipt";
    expect((await e.get(personal + img).expect(200)).body.data.image).toMatch(
      /^data:image\/jpeg/,
    );
    await a.get(path.replace(businessId, other) + img).expect(404);
    await m.get(path + img).expect(200);
    await m.get(personal + img).expect(404);
    await e.get(personal + month + "&export=csv").expect(403);
    const report = async (q = "") =>
      (await m.get(path + month + q).expect(200)).body.data;
    const profit = async () =>
      (await a.get(root + "/analytics").expect(200)).body.data.summary;
    expect(await report()).toMatchObject({
      total: "0.00",
      pending: 1,
      firstPending: today.slice(0, 7),
    });
    expect((await profit()).expenses).toBe("0.00");
    const decide = path + "/" + row.id + "/decision";
    await e.post(decide).send({ status: "POSTED" }).expect(403);
    await a
      .post(decide.replace(businessId, other))
      .send({ status: "POSTED" })
      .expect(409);
    const approve = () => m.post(decide).send({ status: "POSTED" });
    expect(
      (await Promise.all([approve(), approve()])).map((x) => x.status).sort(),
    ).toEqual([200, 409]);
    expect((await profit()).operating).toBe("-90.99");
    const own = (
      await m
        .post(personal)
        .send({ ...form, requestId: uuid() })
        .expect(201)
    ).body.data;
    await m
      .post(path + "/" + own.id + "/decision")
      .send({ status: "POSTED" })
      .expect(409);
    await a
      .post(path + "/" + own.id + "/decision")
      .send({ status: "REJECTED", reason: "Duplicate" })
      .expect(200);
    expect((await e.get(personal + month).expect(200)).body.data.count).toBe(1);
    expect((await report("&status=REJECTED")).total).toBe("0.00");
    await m
      .post(path)
      .send({
        ...form,
        receipt: undefined,
        requestId: uuid(),
        description: "Cash",
        method: "CASH",
        amount: "0.01",
      })
      .expect(201);
    expect(await report("&day=" + today)).toMatchObject({
      total: "91.00",
      cash: "0.01",
      digital: "90.99",
      daily: [{ date: today, total: "91.00" }],
    });
    expect((await report("&q=%5F%25&method=UPI&export=csv")).count).toBe(2);
    await m.post(decide).send({ status: "VOID", reason: "Refund" }).expect(403);
    await a.post(decide).send({ status: "VOID", reason: " " }).expect(400);
    await a.post(decide).send({ status: "VOID", reason: "Refund" }).expect(200);
    await a.post(decide).send({ status: "VOID", reason: "Refund" }).expect(409);
    expect((await profit()).expenses).toBe("0.01");
    expect(
      await db.auditLog.count({ where: { businessId, targetId: row.id } }),
    ).toBe(3);
    const recurring = (
      await a
        .post(path)
        .send({
          ...form,
          date: "2024-01-31",
          requestId: uuid(),
          cadence: "MONTHLY",
        })
        .expect(201)
    ).body.data;
    const url = path + "/" + recurring.id + "/schedule";
    const confirm = () =>
      m.post(url).send({ action: "CONFIRM", due: "2024-02-29" });
    expect(
      (await Promise.all([confirm(), confirm()])).map((x) => x.status).sort(),
    ).toEqual([200, 409]);
    const next = (await m.get(path + "/recurring").expect(200)).body.data;
    expect(next[0].nextDate.slice(0, 10)).toBe("2024-03-31");
    expect(
      (await m.get(path + "?month=2024-02").expect(200)).body.data.rows[0]
        .hasReceipt,
    ).toBe(false);
    await m.post(url).send({ action: "STOP", due: "2024-03-31" }).expect(200);
    expect((await m.get(path + "/recurring")).body.data).toEqual([]);
    await db.expense.createMany({
      data: Array.from({ length: 26 }, () => ({
        businessId,
        categoryId: row.categoryId,
        description: "Pagination",
        amount: "0.01",
        date: new Date("2023-11-02"),
        method: "CASH",
        requestId: uuid(),
      })),
    });
    const pages = path + "?month=2023-11";
    const last = (await a.get(pages + "&page=2").expect(200)).body.data;
    expect(last.rows).toHaveLength(1);
    expect(last.total).toBe("0.26");
    expect(
      (await a.get(pages + "&page=2&export=csv").expect(200)).body.data.rows,
    ).toHaveLength(26);
    const future = (
      await a
        .post(path)
        .send({ ...form, date: today, requestId: uuid(), cadence: "WEEKLY" })
        .expect(201)
    ).body.data;
    await m
      .post(path + "/" + future.id + "/schedule")
      .send({ action: "CONFIRM", due: future.nextDate.slice(0, 10) })
      .expect(409);
    await a
      .post(path + "/" + future.id + "/decision")
      .send({ status: "VOID", reason: "Stop" })
      .expect(200);
    expect((await m.get(path + "/recurring")).body.data).toEqual([]);
  } finally {
    await db.$disconnect();
  }
}, 30000);
