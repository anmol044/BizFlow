import { PrismaClient } from "@prisma/client";
import { it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { token } from "../src/auth.js";

it("handles bill payment statuses, FIFO/targeted settlements, IST buckets, RBAC, and safe CSV export", async () => {
  const url = new URL(process.env.TEST_DATABASE_URL ?? "");
  if (
    url.hostname !== "127.0.0.1" ||
    url.pathname !== "/bizflow_test" ||
    url.search
  )
    throw Error("Use isolated database");
  const db = new PrismaClient({ datasourceUrl: url.href });
  const origin = "http://localhost:5173";
  const api = request(createApp(db, origin, { secret: token() }));
  const auth = "/api/v1/auth/";
  const shops = "/api/v1/businesses";
  const post = (path: string, cookie = "") =>
    api.post(path).set("Origin", origin).set("Cookie", cookie);
  const cookies = (r: request.Response) =>
    r
      .get("Set-Cookie")!
      .map((c) => c.split(";")[0])
      .join("; ");

  try {
    const email = crypto.randomUUID() + "@example.com";
    const ownerPass = token();
    await post(auth + "register")
      .send({ name: "Reg Owner", email, password: ownerPass })
      .expect(201);
    const ownerCookie = cookies(
      await post(auth + "login")
        .send({ identifier: email, password: ownerPass })
        .expect(200),
    );
    const shopRes = await post(shops, ownerCookie)
      .send({ name: "Register Store" })
      .expect(201);
    const shopId = shopRes.body.data.id as string;
    const shop = `${shops}/${shopId}`;

    const staffUser = "invreg_" + crypto.randomUUID().slice(0, 8);
    const staffPass = token();
    await post(`${shop}/staff`, ownerCookie)
      .send({
        name: "Staff One",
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

    const prodRes = await post(`${shop}/inventory/stock-in`, ownerCookie)
      .send({
        mode: "NEW_PACKAGED",
        brand: "Std",
        name: "Pack",
        packLabel: "1 pcs",
        baseUnit: "pcs",
        qty: "50",
        sellingPrice: "100.00",
        lastPurchasePrice: "80.00",
        gstRatePct: "0",
      })
      .expect(201);
    const prodId = prodRes.body.data.product.id as string;

    // Customer with formula-like name to test CSV injection neutralization.
    const custRes = await post(`${shop}/customers`, ownerCookie)
      .send({ name: "=SUM(A1)", phone: "9876543210" })
      .expect(201);
    const customerId = custRes.body.data.id as string;

    // Bill 1: DUE (₹300 Udhaar)
    const bill1Res = await post(`${shop}/bills`, staffCookie)
      .send({
        clientRequestId: "inv-fifo-1",
        items: [{ storeProductId: prodId, qty: "3" }],
        customerId,
        payments: [{ method: "UDHAAR", amount: "300.00" }],
      })
      .expect(201);
    const bill1Id = bill1Res.body.data.id as string;
    expect(bill1Res.body.data.paymentStatus).toBe("DUE");
    expect(bill1Res.body.data.amountPaid).toBe("0.00");
    expect(bill1Res.body.data.amountDue).toBe("300.00");

    // Bill 2: DUE (₹500 Udhaar)
    const bill2Res = await post(`${shop}/bills`, staffCookie)
      .send({
        clientRequestId: "inv-fifo-2",
        items: [{ storeProductId: prodId, qty: "5" }],
        customerId,
        payments: [{ method: "UDHAAR", amount: "500.00" }],
      })
      .expect(201);
    const bill2Id = bill2Res.body.data.id as string;
    expect(bill2Res.body.data.paymentStatus).toBe("DUE");

    // Bill 3: PARTIAL (₹100 Cash + ₹100 UPI + ₹200 Udhaar = ₹400) by Owner
    const bill3Res = await post(`${shop}/bills`, ownerCookie)
      .send({
        clientRequestId: "inv-partial-3",
        items: [{ storeProductId: prodId, qty: "4" }],
        customerId,
        payments: [
          { method: "CASH", amount: "100.00" },
          { method: "UPI", amount: "100.00" },
          { method: "UDHAAR", amount: "200.00" },
        ],
      })
      .expect(201);
    const bill3Id = bill3Res.body.data.id as string;
    expect(bill3Res.body.data.paymentStatus).toBe("PARTIAL");
    expect(bill3Res.body.data.amountPaid).toBe("200.00");
    expect(bill3Res.body.data.amountDue).toBe("200.00");

    // Bill 4: PAID (₹100 Cash) by Owner
    const bill4Res = await post(`${shop}/bills`, ownerCookie)
      .send({
        clientRequestId: "inv-paid-4",
        items: [{ storeProductId: prodId, qty: "1" }],
        payments: [{ method: "CASH", amount: "100.00" }],
      })
      .expect(201);
    const bill4Id = bill4Res.body.data.id as string;
    expect(bill4Res.body.data.paymentStatus).toBe("PAID");

    // Move Bill 4 to IST midnight boundary: 2026-11-18T19:00:00Z = 2026-11-19 00:30 IST (NIGHT)
    await db.bill.update({
      where: { id: bill4Id },
      data: { createdAt: new Date("2026-11-18T19:00:00Z") },
    });

    // FIFO auto-settlement: pay ₹400 -> settles Bill 1 (₹300 -> PAID) + Bill 2 (₹100 -> PARTIAL, ₹400 due)
    const fifoRes = await post(`${shop}/customers/${customerId}/payments`, ownerCookie)
      .send({
        clientRequestId: "fifo-pay-400",
        amount: "400.00",
        paymentMethod: "UPI",
        note: "FIFO test",
      })
      .expect(201);
    expect(fifoRes.body.data.settledBills).toEqual([
      {
        billId: bill1Id,
        billNumber: "INV-0001",
        allocatedAmount: "300.00",
        newPaymentStatus: "PAID",
        newAmountDue: "0.00",
      },
      {
        billId: bill2Id,
        billNumber: "INV-0002",
        allocatedAmount: "100.00",
        newPaymentStatus: "PARTIAL",
        newAmountDue: "400.00",
      },
    ]);
    expect(
      await db.billSettlement.count({ where: { businessId: shopId } }),
    ).toBe(2);

    // Direct bill collect targeting Bill 3 (₹200 due) with ₹300 -> Bill 3 PAID first, spills ₹100 to Bill 2
    const directRes = await post(`${shop}/bills/${bill3Id}/collect`, ownerCookie)
      .send({
        clientRequestId: "direct-collect-300",
        amount: "300.00",
        paymentMethod: "CASH",
        note: "Targeted first",
      })
      .expect(201);
    expect(directRes.body.data.settledBills).toEqual([
      {
        billId: bill3Id,
        billNumber: "INV-0003",
        allocatedAmount: "200.00",
        newPaymentStatus: "PAID",
        newAmountDue: "0.00",
      },
      {
        billId: bill2Id,
        billNumber: "INV-0002",
        allocatedAmount: "100.00",
        newPaymentStatus: "PARTIAL",
        newAmountDue: "300.00",
      },
    ]);

    // Overpayment above remaining customer balance (₹300) rejected
    await post(`${shop}/bills/${bill2Id}/collect`, ownerCookie)
      .send({
        clientRequestId: "direct-overpay",
        amount: "350.00",
        paymentMethod: "CASH",
      })
      .expect(409);

    // IST boundary check in by-time (day + slot)
    const byDay = await api
      .get(`${shop}/invoices/summary/by-time?from=2026-11-19&to=2026-11-19&groupBy=day`)
      .set("Cookie", ownerCookie)
      .expect(200);
    expect(byDay.body.data.rows.length).toBe(1);
    expect(byDay.body.data.rows[0].bucketKey).toBe("2026-11-19");
    expect(byDay.body.data.rows[0].totalBilled).toBe("100.00");

    const bySlot = await api
      .get(`${shop}/invoices/summary/by-time?from=2026-11-19&to=2026-11-19&groupBy=slot`)
      .set("Cookie", ownerCookie)
      .expect(200);
    const night = bySlot.body.data.rows.find(
      (r: { bucketKey: string }) => r.bucketKey === "NIGHT",
    );
    expect(night.billCount).toBe(1);
    expect(night.totalBilled).toBe("100.00");

    // by-staff totals match exact bills
    const byStaff = await api
      .get(`${shop}/invoices/summary/by-staff`)
      .set("Cookie", ownerCookie)
      .expect(200);
    expect(byStaff.body.data.rows.length).toBe(2);
    const staffRow = byStaff.body.data.rows.find(
      (r: { name: string }) => r.name === "Staff One",
    );
    expect(staffRow.billCount).toBe(2);
    expect(staffRow.totalBilled).toBe("800.00");
    expect(staffRow.totalCollected).toBe("500.00"); // 300 + 100 + 100 settled later
    expect(staffRow.totalDue).toBe("300.00");
    expect(staffRow.settledLater).toBe("500.00");

    // EMPLOYEE scoping: own bills today only, 403 on summaries & export, no cost/margin
    const empBills = await api
      .get(`${shop}/bills?from=2020-01-01&to=2030-01-01`)
      .set("Cookie", staffCookie)
      .expect(200);
    expect(empBills.body.data.bills.length).toBe(2);
    expect(empBills.body.data.summary.estimatedMargin).toBeUndefined();
    await api.get(`${shop}/bills/${bill3Id}`).set("Cookie", staffCookie).expect(404);
    await api
      .get(`${shop}/invoices/summary/by-staff`)
      .set("Cookie", staffCookie)
      .expect(403);
    await api
      .get(`${shop}/invoices/summary/by-time`)
      .set("Cookie", staffCookie)
      .expect(403);
    await api
      .get(`${shop}/invoices/export`)
      .set("Cookie", staffCookie)
      .expect(403);

    // CSV export formula-injection neutralization
    const csvRes = await api
      .get(`${shop}/invoices/export`)
      .set("Cookie", ownerCookie)
      .expect(200);
    expect(csvRes.headers["content-type"]).toContain("text/csv");
    expect(csvRes.text).toContain("Bill Number,Date (IST),Time (IST)");
    expect(csvRes.text).toContain("'=SUM(A1)");
    expect(csvRes.text).not.toMatch(/,=SUM\(A1\)/);
  } finally {
    await db.$disconnect();
  }
}, 45000);
