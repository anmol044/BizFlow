import {database} from "../src/database.js";

import { it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { token } from "../src/auth.js";

it("enforces Shop & Receipt Settings RBAC, validation, and exposes UPI/receipt metadata on bills & credit notes", async () => {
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
    // 1. Register Owner + Shop + Manager + Employee
    const email = crypto.randomUUID() + "@example.com";
    const ownerPass = token();
    await post(auth + "register")
      .send({ name: "S2 Owner", email, password: ownerPass })
      .expect(201);
    const ownerCookie = cookies(
      await post(auth + "login")
        .send({ identifier: email, password: ownerPass })
        .expect(200),
    );
    const shopId = (
      await post(shops, ownerCookie).send({ name: "Gupta Kirana" }).expect(201)
    ).body.data.id as string;
    const shop = `${shops}/${shopId}`;

    const mgrUser = "s2mgr_" + crypto.randomUUID().slice(0, 8);
    const mgrPass = token();
    await post(`${shop}/staff`, ownerCookie)
      .send({ name: "S2 Mgr", username: mgrUser, password: mgrPass, role: "MANAGER" })
      .expect(201);
    const mgrCookie = cookies(
      await post(auth + "login")
        .send({ identifier: mgrUser, password: mgrPass })
        .expect(200),
    );

    const empUser = "s2emp_" + crypto.randomUUID().slice(0, 8);
    const empPass = token();
    await post(`${shop}/staff`, ownerCookie)
      .send({ name: "S2 Staff", username: empUser, password: empPass, role: "EMPLOYEE" })
      .expect(201);
    const empCookie = cookies(
      await post(auth + "login")
        .send({ identifier: empUser, password: empPass })
        .expect(200),
    );

    // 2. Default GET works for all 3 roles with zero financial/secret leaks
    for (const c of [ownerCookie, mgrCookie, empCookie]) {
      const r = await get(`${shop}/settings`, c).expect(200);
      expect(r.body.data.name).toBe("Gupta Kirana");
      expect(r.body.data.defaultPrintFormat).toBe("THERMAL_80");
      expect(r.body.data.receiptFooter).toBe("Thank you! Visit again.");
      expect(r.body.data.upiPayeeName).toBe("Gupta Kirana");
      expect(r.body.data.upiId).toBeNull();
      expect(r.body.data.isGstRegistered).toBeUndefined();
      expect(r.body.data.settings).toBeUndefined();
    }

    // 3. MANAGER and EMPLOYEE are strictly blocked (403) from PATCH /settings
    await patch(`${shop}/settings`, mgrCookie)
      .send({ upiId: "hacker@upi" })
      .expect(403);
    await patch(`${shop}/settings`, empCookie)
      .send({ upiId: "hacker@upi" })
      .expect(403);

    // 4. OWNER validation checks (bad UPI ID, bad GSTIN, bad format)
    await patch(`${shop}/settings`, ownerCookie)
      .send({ upiId: "not-a-upi-id" })
      .expect(400);
    await patch(`${shop}/settings`, ownerCookie)
      .send({ gstin: "12345" })
      .expect(400);
    await patch(`${shop}/settings`, ownerCookie)
      .send({ defaultPrintFormat: "LETTER" })
      .expect(400);

    // 5. OWNER saves valid receipt & UPI settings
    const saved = await patch(`${shop}/settings`, ownerCookie)
      .send({
        address: "12 Main Bazaar, Jaipur",
        phone: "9876543210",
        gstin: "08abcde1234f1z5",
        upiId: "guptakirana@upi",
        upiPayeeName: "Gupta Kirana Store",
        receiptFooter: "Visit again soon!",
        defaultPrintFormat: "THERMAL_58",
      })
      .expect(200);
    expect(saved.body.data.gstin).toBe("08ABCDE1234F1Z5");
    expect(saved.body.data.upiId).toBe("guptakirana@upi");
    expect(saved.body.data.upiPayeeName).toBe("Gupta Kirana Store");
    expect(saved.body.data.defaultPrintFormat).toBe("THERMAL_58");

    // 6. Staff sees updated public UPI/receipt metadata
    const empRead = await get(`${shop}/settings`, empCookie).expect(200);
    expect(empRead.body.data.upiId).toBe("guptakirana@upi");

    // 7. Create product + bill + void credit note; verify business snapshot includes UPI/receipt fields
    const prod = (
      await post(`${shop}/inventory/stock-in`, ownerCookie)
        .send({
          mode: "NEW_PACKAGED",
          brand: "Parle",
          name: "Parle-G",
          packLabel: "100 g",
          baseUnit: "pcs",
          qty: "10",
          sellingPrice: "10.00",
          lastPurchasePrice: "7.00",
          gstRatePct: "5",
          priceIsTaxInclusive: true,
        })
        .expect(201)
    ).body.data.product;

    const billRes = await post(`${shop}/bills`, empCookie)
      .send({
        clientRequestId: "s2-bill-" + crypto.randomUUID(),
        items: [{ storeProductId: prod.id, qty: "2" }],
        payments: [{ method: "UPI", amount: "20.00" }],
      })
      .expect(201);
    const bill = billRes.body.data;
    expect(bill.business.upiId).toBe("guptakirana@upi");
    expect(bill.business.upiPayeeName).toBe("Gupta Kirana Store");
    expect(bill.business.receiptFooter).toBe("Visit again soon!");
    expect(bill.business.defaultPrintFormat).toBe("THERMAL_58");

    const cnRes = await post(`${shop}/bills/${bill.id}/void`, ownerCookie)
      .send({
        reason: "WRONG_ITEM",
        refundMethod: "UPI",
        idempotencyKey: "s2-void-" + crypto.randomUUID(),
      })
      .expect(201);
    expect(cnRes.body.data.business.upiId).toBe("guptakirana@upi");
    expect(cnRes.body.data.business.receiptFooter).toBe("Visit again soon!");
    expect(cnRes.body.data.business.defaultPrintFormat).toBe("THERMAL_58");

    // 8. Cross-shop isolation: another owner gets 404
    const otherEmail = crypto.randomUUID() + "@example.com";
    const otherPass = token();
    await post(auth + "register")
      .send({ name: "Other Owner", email: otherEmail, password: otherPass })
      .expect(201);
    const otherCookie = cookies(
      await post(auth + "login")
        .send({ identifier: otherEmail, password: otherPass })
        .expect(200),
    );
    await get(`${shop}/settings`, otherCookie).expect(404);
    await patch(`${shop}/settings`, otherCookie)
      .send({ upiId: "evil@upi" })
      .expect(404);
  } finally {
    await db.$disconnect();
  }
}, 30_000);
