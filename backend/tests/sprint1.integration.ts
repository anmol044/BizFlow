import {database} from "../src/database.js";

import { it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { token } from "../src/auth.js";
import { formatIstDateKey } from "../src/invoices.js";

it("handles Void, Partial Return (RESTOCK & DAMAGED), Store Credit Exchange, Staff Requests, Day-End Cash Close, Reopen, and Role Isolation", async () => {
  const url = new URL(process.env.TEST_DATABASE_URL ?? "");
  if (
    url.hostname !== "127.0.0.1" ||
    url.pathname !== "/bizflow_test" ||
    url.search
  ) {
    throw Error("Use isolated database");
  }
  const db = database(url.href);
  const origin = "http://localhost:5173";
  const api = request(createApp(db, origin, { secret: token() }));
  const auth = "/api/v1/auth/";
  const shops = "/api/v1/businesses";
  const post = (path: string, cookie = "") =>
    api.post(path).set("Origin", origin).set("Cookie", cookie);
  const patch = (path: string, cookie = "") =>
    api.patch(path).set("Origin", origin).set("Cookie", cookie);
  const get = (path: string, cookie = "") =>
    api.get(path).set("Origin", origin).set("Cookie", cookie);
  const cookies = (r: request.Response) =>
    r
      .get("Set-Cookie")!
      .map((c) => c.split(";")[0])
      .join("; ");

  try {
    // 1. Create Owner, shop, Manager, Staff
    const email = crypto.randomUUID() + "@example.com";
    const ownerPass = token();
    await post(auth + "register")
      .send({ name: "S1 Owner", email, password: ownerPass })
      .expect(201);
    const ownerCookie = cookies(
      await post(auth + "login")
        .send({ identifier: email, password: ownerPass })
        .expect(200),
    );
    const shopId = (
      await post(shops, ownerCookie).send({ name: "Sprint1 Store" }).expect(201)
    ).body.data.id as string;
    const shop = `${shops}/${shopId}`;

    await patch(`${shop}/accounting/settings`, ownerCookie)
      .send({ isGstRegistered: true })
      .expect(200);

    const mgrUser = "s1mgr_" + crypto.randomUUID().slice(0, 8);
    const mgrPass = token();
    await post(`${shop}/staff`, ownerCookie)
      .send({ name: "S1 Mgr", username: mgrUser, password: mgrPass, role: "MANAGER" })
      .expect(201);
    const mgrCookie = cookies(
      await post(auth + "login")
        .send({ identifier: mgrUser, password: mgrPass })
        .expect(200),
    );

    const empUser = "s1emp_" + crypto.randomUUID().slice(0, 8);
    const empPass = token();
    await post(`${shop}/staff`, ownerCookie)
      .send({ name: "S1 Staff", username: empUser, password: empPass, role: "EMPLOYEE" })
      .expect(201);
    const empCookie = cookies(
      await post(auth + "login")
        .send({ identifier: empUser, password: empPass })
        .expect(200),
    );

    // 2. Opening Cash ₹2,000 + 1 product (cost ₹60 ex-GST, sell ₹105 incl 5% GST)
    await post(`${shop}/accounting/entries`, ownerCookie)
      .send({ type: "OWNER_CAPITAL", account: "CASH", amount: "2000.00" })
      .expect(201);

    const pRes = await post(`${shop}/inventory/stock-in`, ownerCookie)
      .send({
        mode: "NEW_PACKAGED",
        brand: "Test",
        name: "Tea Pack",
        packLabel: "250 g",
        baseUnit: "pcs",
        qty: "10",
        sellingPrice: "105.00",
        lastPurchasePrice: "60.00",
        purchasePriceIsTaxInclusive: false,
        gstRatePct: "5",
        priceIsTaxInclusive: true,
      })
      .expect(201);
    const prodId = pRes.body.data.product.id as string;

    const custId = (
      await post(`${shop}/customers`, ownerCookie)
        .send({ name: "Ramesh Kumar", phone: "9876543210" })
        .expect(201)
    ).body.data.id as string;

    // 3. Employee creates Bill 1: qty 2 (₹210 total: ₹200 base + ₹10 GST), paid ₹120 CASH + ₹90 UDHAAR
    const b1Res = await post(`${shop}/bills`, empCookie)
      .send({
        clientRequestId: "s1-bill-1-" + crypto.randomUUID(),
        customerId: custId,
        items: [{ storeProductId: prodId, qty: "2" }],
        payments: [
          { method: "CASH", amount: "120.00" },
          { method: "UDHAAR", amount: "90.00" },
        ],
      })
      .expect(201);
    const b1 = b1Res.body.data;
    const bi1Id = b1.items[0].id as string;

    // 4. RBAC: EMPLOYEE blocked from direct Void, Return, Credit Notes, Cash Close
    await post(`${shop}/bills/${b1.id}/void`, empCookie).send({ reason: "WRONG_ITEM" }).expect(403);
    await post(`${shop}/bills/${b1.id}/returns`, empCookie)
      .send({ reason: "WRONG_ITEM", items: [{ billItemId: bi1Id, qty: "1", condition: "RESTOCK" }], refundMethod: "CASH" })
      .expect(403);
    await get(`${shop}/credit-notes`, empCookie).expect(403);
    await get(`${shop}/cash-close/preview`, empCookie).expect(403);
    await post(`${shop}/cash-close`, empCookie).send({ countedCash: "2000.00" }).expect(403);

    // EMPLOYEE CAN submit Ask to cancel on own bill today
    const reqRes = await post(`${shop}/bills/${b1.id}/action-request`, empCookie)
      .send({ reason: "WRONG_QTY", note: "Customer wanted 1" })
      .expect(201);
    expect(reqRes.body.data.status).toBe("PENDING");

    // Owner Home sees pending cancel request in alerts
    const homeBefore = await get(`${shop}/dashboard/home`, ownerCookie).expect(200);
    expect(homeBefore.body.data.alerts.pendingCancelRequestsCount).toBe(1);

    // 5. Partial Return (qty 1, ₹105): ₹90 reduces Udhaar FIRST, ₹15 refunded as CASH, RESTOCK
    const retIdem = "s1-ret-1-" + crypto.randomUUID();
    const retRes = await post(`${shop}/bills/${b1.id}/returns`, mgrCookie)
      .send({
        idempotencyKey: retIdem,
        reason: "WRONG_QTY",
        items: [{ billItemId: bi1Id, qty: "1", condition: "RESTOCK" }],
        refundMethod: "CASH",
      })
      .expect(201);
    expect(retRes.body.data.creditNoteNumber.length).toBeLessThanOrEqual(16);
    expect(retRes.body.data.creditNoteNumber).toMatch(/^CN-\d{4}-0001$/);
    // MANAGER must NOT receive unitCostSnapshot!
    expect(retRes.body.data.items[0].unitCostSnapshot).toBeUndefined();

    // Idempotency: repeating same key returns 200 without double refund
    const retDup = await post(`${shop}/bills/${b1.id}/returns`, mgrCookie)
      .send({
        idempotencyKey: retIdem,
        reason: "WRONG_QTY",
        items: [{ billItemId: bi1Id, qty: "1", condition: "RESTOCK" }],
        refundMethod: "CASH",
      })
      .expect(200);
    expect(retDup.body.data.idempotent).toBe(true);

    // Over-return rejected (409)
    await post(`${shop}/bills/${b1.id}/returns`, mgrCookie)
      .send({
        reason: "WRONG_QTY",
        items: [{ billItemId: bi1Id, qty: "2", condition: "RESTOCK" }],
        refundMethod: "CASH",
      })
      .expect(409);

    // Cannot VOID a partially returned bill (409)
    await post(`${shop}/bills/${b1.id}/void`, ownerCookie).send({ reason: "OTHER" }).expect(409);

    // Return remaining qty 1 as DAMAGED refunded to STORE_CREDIT (Exchange flow)
    const ret2 = await post(`${shop}/bills/${b1.id}/returns`, ownerCookie)
      .send({
        reason: "DAMAGED",
        items: [{ billItemId: bi1Id, qty: "1", condition: "DAMAGED" }],
        refundMethod: "STORE_CREDIT",
      })
      .expect(201);
    expect(ret2.body.data.items[0].unitCostSnapshot).toBe("60.00");

    // Verify customer Udhaar = ₹0 and Store Credit = ₹105
    const custAfter = await get(`${shop}/customers/${custId}`, ownerCookie).expect(200);
    expect(custAfter.body.data.customer.currentBalance).toBe("0.00");
    expect(custAfter.body.data.customer.storeCreditBalance).toBe("105.00");

    // Verify sellable stock: started 10, sold 2 (=8), restocked 1 (=9), damaged 1 (=stays 9!)
    const prods = await get(`${shop}/products`, ownerCookie).expect(200);
    expect(prods.body.data[0].currentQty).toBe("9");

    // 6. Exchange Bill 2 using Store Credit (₹105)
    await post(`${shop}/bills`, ownerCookie)
      .send({
        clientRequestId: "s1-bill-2-" + crypto.randomUUID(),
        customerId: custId,
        items: [{ storeProductId: prodId, qty: "1" }],
        payments: [{ method: "STORE_CREDIT", amount: "105.00" }],
      })
      .expect(201);

    const custAfterEx = await get(`${shop}/customers/${custId}`, ownerCookie).expect(200);
    expect(custAfterEx.body.data.customer.storeCreditBalance).toBe("0.00");

    // 7. Full Void on Bill 3 (Cash ₹105)
    const b3Res = await post(`${shop}/bills`, ownerCookie)
      .send({
        clientRequestId: "s1-bill-3-" + crypto.randomUUID(),
        items: [{ storeProductId: prodId, qty: "1" }],
        payments: [{ method: "CASH", amount: "105.00" }],
      })
      .expect(201);
    await post(`${shop}/bills/${b3Res.body.data.id}/void`, mgrCookie)
      .send({ reason: "WRONG_ITEM", refundMethod: "CASH" })
      .expect(201);

    // 8. Check Balance Sheet is balanced & Cash Close expected cash matches drawer to the paisa
    const bs = await get(`${shop}/accounting/balance-sheet`, ownerCookie).expect(200);
    expect(bs.body.data.isBalanced).toBe(true);
    expect(bs.body.data.balanceDiff).toBe("0.00");

    // Cash math: 2000 (opening) + 120 (b1 cash) - 15 (ret1 cash) + 105 (b3 cash) - 105 (b3 void cash) = 2105.00
    const todayKey = formatIstDateKey(new Date());
    const ccPreview = await get(`${shop}/cash-close/preview?date=${todayKey}`, mgrCookie).expect(200);
    expect(ccPreview.body.data.drawer.expectedCash).toBe("2105.00");
    expect(ccPreview.body.data.drawer.cashRefunds).toBe("120.00");

    // Close day Short by ₹50 (counted 2055) — note required!
    await post(`${shop}/cash-close`, mgrCookie)
      .send({ date: todayKey, countedCash: "2055.00" })
      .expect(400);
    await post(`${shop}/cash-close`, mgrCookie)
      .send({ date: todayKey, countedCash: "2055.00", note: "Short ₹50 coin mixup", adjustDrawer: true })
      .expect(201);

    // While today is CLOSED, new expense today returns 409 DAY_CLOSED!
    await post(`${shop}/expenses`, ownerCookie)
      .send({ amount: "20.00", category: "TEA_SNACKS", paymentMethod: "CASH" })
      .expect(409);

    // Balance sheet STILL balanced after Short variance journal!
    const bsAfterClose = await get(`${shop}/accounting/balance-sheet`, ownerCookie).expect(200);
    expect(bsAfterClose.body.data.isBalanced).toBe(true);

    // MANAGER cannot reopen (403); OWNER CAN reopen!
    await post(`${shop}/cash-close/${todayKey}/reopen`, mgrCookie)
      .send({ reason: "Forgot tea" })
      .expect(403);
    await post(`${shop}/cash-close/${todayKey}/reopen`, ownerCookie)
      .send({ reason: "Forgot evening tea" })
      .expect(200);

    // After reopen, variance reversed cleanly and expected cash is back to ₹2105.00!
    const ccAfterReopen = await get(`${shop}/cash-close/preview?date=${todayKey}`, ownerCookie).expect(200);
    expect(ccAfterReopen.body.data.drawer.expectedCash).toBe("2105.00");
    const bsAfterReopen = await get(`${shop}/accounting/balance-sheet`, ownerCookie).expect(200);
    expect(bsAfterReopen.body.data.isBalanced).toBe(true);

    // New expense now allowed again
    await post(`${shop}/expenses`, ownerCookie)
      .send({ amount: "20.00", category: "TEA_SNACKS", paymentMethod: "CASH" })
      .expect(201);
  } finally {
    await db.$disconnect();
  }
}, 30000);
