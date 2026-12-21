import {database} from "../src/database.js";

import { it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { token } from "../src/auth.js";

it("handles Udhaar collections, customer guards, expense summaries, voiding, and staff restrictions", async () => {
  const url = new URL(process.env.TEST_DATABASE_URL ?? "");
  if (
    url.hostname !== "127.0.0.1" ||
    url.pathname !== "/bizflow_test" ||
    url.search
  )
    throw Error("Use isolated database");
  const db = database(url.href);
  const origin = "http://localhost:5173";
  const api = request(createApp(db, origin, { secret: token() }));
  const auth = "/api/v1/auth/";
  const shops = "/api/v1/businesses";
  const post = (path: string, cookie = "") =>
    api.post(path).set("Origin", origin).set("Cookie", cookie);
  const patch = (path: string, cookie = "") =>
    api.patch(path).set("Origin", origin).set("Cookie", cookie);
  const cookies = (r: request.Response) =>
    r
      .get("Set-Cookie")!
      .map((c) => c.split(";")[0])
      .join("; ");

  try {
    const email = crypto.randomUUID() + "@example.com";
    const ownerPass = token();
    await post(auth + "register")
      .send({ name: "Ledger Owner", email, password: ownerPass })
      .expect(201);
    const ownerCookie = cookies(
      await post(auth + "login")
        .send({ identifier: email, password: ownerPass })
        .expect(200),
    );
    const shopRes = await post(shops, ownerCookie)
      .send({ name: "Khata Store" })
      .expect(201);
    const shopId = shopRes.body.data.id as string;
    const shop = `${shops}/${shopId}`;

    const staffUser = "exp_" + crypto.randomUUID().slice(0, 8);
    const staffPass = token();
    await post(`${shop}/staff`, ownerCookie)
      .send({
        name: "Counter Staff",
        username: staffUser,
        password: staffPass,
        role: "EMPLOYEE",
      })
      .expect(201);
    const staffCookie = cookies(
      await post(auth + "login")
        .send({ identifier: staffUser, password: staffPass })
        .expect(200),
    );

    // Seed product and sell on Udhaar to build balance
    const prodRes = await post(`${shop}/inventory/stock-in`, ownerCookie)
      .send({
        mode: "NEW_PACKAGED",
        brand: "Demo",
        name: "Oil Tin",
        packLabel: "1 L",
        baseUnit: "pcs",
        qty: "10",
        sellingPrice: "200.00",
        gstRatePct: "0",
      })
      .expect(201);
    const prodId = prodRes.body.data.product.id as string;

    // Staff adds customers
    const custARes = await post(`${shop}/customers`, staffCookie)
      .send({ name: "Sita Devi", phone: "9876543210" })
      .expect(201);
    const custA = custARes.body.data.id as string;
    await post(`${shop}/customers`, staffCookie)
      .send({ name: "Zero Balance Customer" })
      .expect(201);

    await post(`${shop}/bills`, staffCookie)
      .send({
        clientRequestId: "udhaar-sale-001",
        items: [{ storeProductId: prodId, qty: "1" }],
        customerId: custA,
        payments: [{ method: "UDHAAR", amount: "200.00" }],
      })
      .expect(201);

    // Customers summary & filter hasBalance=true
    const listRes = await api
      .get(`${shop}/customers?hasBalance=true&sort=balance_desc`)
      .set("Cookie", staffCookie)
      .expect(200);
    expect(listRes.body.data.customers.length).toBe(1);
    expect(listRes.body.data.summary).toEqual({
      totalPending: "200.00",
      debtorsCount: 1,
    });

    // Reject deactivating customer while balance > 0
    await patch(`${shop}/customers/${custA}`, ownerCookie)
      .send({ isActive: false })
      .expect(409);

    // Staff forbidden from editing/deactivating customer
    await patch(`${shop}/customers/${custA}`, staffCookie)
      .send({ name: "Nope" })
      .expect(403);

    // Overpayment rejected (409)
    await post(`${shop}/customers/${custA}/payments`, staffCookie)
      .send({
        clientRequestId: "pay-over-001",
        amount: "250.00",
        paymentMethod: "CASH",
      })
      .expect(409);

    // Partial Udhaar collection by Staff + idempotent retry
    const payRes = await post(`${shop}/customers/${custA}/payments`, staffCookie)
      .send({
        clientRequestId: "pay-partial-001",
        amount: "120.00",
        paymentMethod: "UPI",
        note: "PhonePe",
      })
      .expect(201);
    expect(payRes.body.data.customer.currentBalance).toBe("80.00");

    const payRetry = await post(
      `${shop}/customers/${custA}/payments`,
      staffCookie,
    )
      .send({
        clientRequestId: "pay-partial-001",
        amount: "120.00",
        paymentMethod: "UPI",
        note: "PhonePe",
      })
      .expect(200);
    expect(payRetry.body.data.idempotent).toBe(true);
    expect(payRetry.body.data.customer.currentBalance).toBe("80.00");

    // Customer detail shows CREDIT_SALE + PAYMENT_RECEIVED with billNumber
    const detailRes = await api
      .get(`${shop}/customers/${custA}`)
      .set("Cookie", staffCookie)
      .expect(200);
    expect(detailRes.body.data.ledger.length).toBe(2);
    expect(
      detailRes.body.data.ledger.some(
        (e: { billNumber: string | null }) => e.billNumber === "INV-0001",
      ),
    ).toBe(true);

    // Clear remaining balance and deactivate customer
    await post(`${shop}/customers/${custA}/payments`, staffCookie)
      .send({
        clientRequestId: "pay-final-001",
        amount: "80.00",
        paymentMethod: "CASH",
      })
      .expect(201);
    await patch(`${shop}/customers/${custA}`, ownerCookie)
      .send({ isActive: false })
      .expect(200);

    // --- Daily Expenses ---
    // Owner inserts an older expense (yesterday)
    const yesterday = new Date(Date.now() - 2 * 86400000).toISOString();
    await post(`${shop}/expenses`, ownerCookie)
      .send({
        clientRequestId: "exp-old-001",
        amount: "500.00",
        category: "UTILITIES",
        paymentMethod: "UPI",
        note: "Old bill",
        incurredAt: yesterday,
      })
      .expect(201);

    // Staff adds today's cash & digital expenses + idempotent retry
    const cashExp = await post(`${shop}/expenses`, staffCookie)
      .send({
        clientRequestId: "exp-cash-001",
        amount: "45.50",
        category: "TEA_SNACKS",
        paymentMethod: "CASH",
        note: "Morning tea",
      })
      .expect(201);
    const cashExpRetry = await post(`${shop}/expenses`, staffCookie)
      .send({
        clientRequestId: "exp-cash-001",
        amount: "45.50",
        category: "TEA_SNACKS",
        paymentMethod: "CASH",
      })
      .expect(200);
    expect(cashExpRetry.body.data.id).toBe(cashExp.body.data.id);

    const upiExp = await post(`${shop}/expenses`, staffCookie)
      .send({
        clientRequestId: "exp-upi-001",
        amount: "150.00",
        category: "DELIVERY",
        paymentMethod: "UPI",
      })
      .expect(201);

    // Owner also adds an expense TODAY (staff MUST NOT see it).
    await post(`${shop}/expenses`, ownerCookie)
      .send({
        clientRequestId: "exp-owner-today-001",
        amount: "300.00",
        category: "STAFF_ADVANCE",
        paymentMethod: "CASH",
        note: "Owner advance",
      })
      .expect(201);

    // Staff sees ONLY their OWN today expenses even if requesting old date range
    const staffExpenses = await api
      .get(`${shop}/expenses?from=2020-01-01&to=2030-01-01`)
      .set("Cookie", staffCookie)
      .expect(200);
    expect(staffExpenses.body.data.expenses.length).toBe(2);
    expect(staffExpenses.body.data.summary).toEqual({
      totalAmount: "195.50",
      cashTotal: "45.50",
      digitalTotal: "150.00",
      count: 2,
    });

    // Staff forbidden from voiding expense
    await post(`${shop}/expenses/${upiExp.body.data.id}/void`, staffCookie)
      .send({ reason: "Nope" })
      .expect(403);

    // Owner voids UPI expense; summary excludes voided row, list includes struck-through row
    await post(`${shop}/expenses/${upiExp.body.data.id}/void`, ownerCookie)
      .send({ reason: "Duplicate entry" })
      .expect(200);

    const ownerExpenses = await api
      .get(`${shop}/expenses?from=2020-01-01&to=2030-01-01&includeVoided=true`)
      .set("Cookie", ownerCookie)
      .expect(200);
    expect(ownerExpenses.body.data.expenses.length).toBe(4);
    expect(ownerExpenses.body.data.summary).toEqual({
      totalAmount: "845.50",
      cashTotal: "345.50",
      digitalTotal: "500.00",
      count: 3,
    });
  } finally {
    await db.$disconnect();
  }
}, 45000);
