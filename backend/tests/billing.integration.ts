import { PrismaClient } from "@prisma/client";
import { it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { token } from "../src/auth.js";

it("handles Rule 35 GST, split payments, Udhaar ledger, atomic oversell, idempotency, and staff redaction", async () => {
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
    // Register Owner + create Shop + Staff
    const email = crypto.randomUUID() + "@example.com";
    const ownerPass = token();
    await post(auth + "register")
      .send({ name: "Bill Owner", email, password: ownerPass })
      .expect(201);
    const ownerCookie = cookies(
      await post(auth + "login")
        .send({ identifier: email, password: ownerPass })
        .expect(200),
    );
    const shopRes = await post(shops, ownerCookie)
      .send({ name: "Pos Store" })
      .expect(201);
    const shopId = shopRes.body.data.id as string;
    const shop = `${shops}/${shopId}`;

    const staffUser = "cash_" + crypto.randomUUID().slice(0, 8);
    const staffPass = token();
    await post(`${shop}/staff`, ownerCookie)
      .send({
        name: "Pos Staff",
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

    // Seed two store products: 1 GST-inclusive (18%), 1 GST-exclusive (5%)
    const inclRes = await post(`${shop}/inventory/stock-in`, ownerCookie)
      .send({
        mode: "NEW_PACKAGED",
        brand: "Alpha",
        name: "Soap Pack",
        packLabel: "1 pcs",
        baseUnit: "pcs",
        qty: "10",
        sellingPrice: "118.00",
        lastPurchasePrice: "90.00",
        gstRatePct: "18",
        priceIsTaxInclusive: true,
      })
      .expect(201);
    const inclId = inclRes.body.data.product.id as string;

    const exclRes = await post(`${shop}/inventory/stock-in`, ownerCookie)
      .send({
        mode: "LOOSE",
        name: "Sugar",
        baseUnit: "kg",
        qty: "10",
        sellingPrice: "100.00",
        lastPurchasePrice: "82.00",
        gstRatePct: "5",
        priceIsTaxInclusive: false,
      })
      .expect(201);
    const exclId = exclRes.body.data.product.id as string;

    // Customer quick-create + partial unique phone check + multiple null phones allowed
    const custRes = await post(`${shop}/customers`, staffCookie)
      .send({ name: "Ramesh Verma", phone: "9876543210" })
      .expect(201);
    const customerId = custRes.body.data.id as string;
    await post(`${shop}/customers`, staffCookie)
      .send({ name: "Duplicate Phone", phone: "9876543210" })
      .expect(409);
    await post(`${shop}/customers`, staffCookie)
      .send({ name: "No Phone 1" })
      .expect(201);
    await post(`${shop}/customers`, staffCookie)
      .send({ name: "No Phone 2" })
      .expect(201);

    // Inclusive (118 * 1 = 118, base 100, gst 18) + Exclusive (100 * 1 = 100, gst 5, total 105) => grandTotal = 223.00
    // Reject payment mismatch by 0.01
    await post(`${shop}/bills`, staffCookie)
      .send({
        clientRequestId: "bill-mismatch-001",
        items: [
          { storeProductId: inclId, qty: "1" },
          { storeProductId: exclId, qty: "1" },
        ],
        payments: [{ method: "CASH", amount: "222.99" }],
      })
      .expect(400);

    // Reject UDHAAR without customerId
    await post(`${shop}/bills`, staffCookie)
      .send({
        clientRequestId: "bill-udhaar-nocust",
        items: [{ storeProductId: inclId, qty: "1" }],
        payments: [{ method: "UDHAAR", amount: "118.00" }],
      })
      .expect(400);

    // 5-method split payment + cashTendered change calculation + EMPLOYEE cost stripping
    const splitReqId = "bill-split-all-5";
    const splitRes = await post(`${shop}/bills`, staffCookie)
      .send({
        clientRequestId: splitReqId,
        items: [
          { storeProductId: inclId, qty: "1" },
          { storeProductId: exclId, qty: "1" },
        ],
        payments: [
          { method: "CASH", amount: "50.00" },
          { method: "UPI", amount: "50.00", reference: "UTR1234" },
          { method: "DEBIT_CARD", amount: "40.00", reference: "1234" },
          { method: "CREDIT_CARD", amount: "43.00", reference: "5678" },
          { method: "UDHAAR", amount: "40.00" },
        ],
        cashTendered: "100.00",
        customerId,
      })
      .expect(201);

    const bill = splitRes.body.data;
    expect(bill.billNumber).toBe("INV-0001");
    expect(bill.subtotal).toBe("218.00");
    expect(bill.taxableValue).toBe("200.00");
    expect(bill.totalGst).toBe("23.00");
    expect(bill.grandTotal).toBe("223.00");
    expect(bill.cashTendered).toBe("100.00");
    expect(bill.changeReturned).toBe("50.00");
    expect(bill.customer.currentBalance).toBe("40.00");
    for (const item of bill.items) {
      expect(item.unitCostSnapshot).toBeUndefined();
    }

    // Idempotent retry returns same bill without double-deducting stock
    const retryRes = await post(`${shop}/bills`, staffCookie)
      .send({
        clientRequestId: splitReqId,
        items: [
          { storeProductId: inclId, qty: "1" },
          { storeProductId: exclId, qty: "1" },
        ],
        payments: [
          { method: "CASH", amount: "50.00" },
          { method: "UPI", amount: "50.00", reference: "UTR1234" },
          { method: "DEBIT_CARD", amount: "40.00", reference: "1234" },
          { method: "CREDIT_CARD", amount: "43.00", reference: "5678" },
          { method: "UDHAAR", amount: "40.00" },
        ],
        cashTendered: "100.00",
        customerId,
      })
      .expect(200);
    expect(retryRes.body.data.id).toBe(bill.id);
    expect(retryRes.body.data.idempotent).toBe(true);

    const afterSplit = await db.storeProduct.findUnique({
      where: { id: inclId },
    });
    expect(afterSplit?.currentQty.toString()).toBe("9");
    expect(
      await db.customerLedgerEntry.count({
        where: { businessId: shopId, customerId, entryType: "CREDIT_SALE" },
      }),
    ).toBe(1);

    // Owner sees unitCostSnapshot on GET bill detail (landed incl. 18% GST for non-GST shop: 90 * 1.18 = 106.20)
    const ownerDetail = await api
      .get(`${shop}/bills/${bill.id}`)
      .set("Cookie", ownerCookie)
      .expect(200);
    expect(
      ownerDetail.body.data.items.some(
        (i: { unitCostSnapshot?: string }) => i.unitCostSnapshot === "106.20",
      ),
    ).toBe(true);

    // Proportional flat discount test: sum(lineDiscountAmount) === discountAmount
    const discRes = await post(`${shop}/bills`, ownerCookie)
      .send({
        clientRequestId: "bill-discount-001",
        items: [
          { storeProductId: inclId, qty: "1" },
          { storeProductId: exclId, qty: "1" },
        ],
        discountAmount: "10.00",
        payments: [{ method: "UPI", amount: "212.77" }], // computed below? Check!
      });
    // Actually verify server rejects wrong total and accept exact computed total:
    // raw: incl=118, excl=100, subtotal=218. disc=10.
    // incl share = round(10 * 118 / 218, 2) = 5.41; excl share = 4.59.
    // incl lineTotal = 118 - 5.41 = 112.59; excl base = 100 - 4.59 = 95.41, gst = round(4.7705) = 4.77, lineTotal = 100.18
    // grandTotal = 112.59 + 100.18 = 212.77!
    expect(discRes.status).toBe(201);
    expect(discRes.body.data.billNumber).toBe("INV-0002");
    expect(discRes.body.data.discountAmount).toBe("10.00");
    expect(discRes.body.data.grandTotal).toBe("212.77");
    const discSum = discRes.body.data.items.reduce(
      (sum: number, i: { lineDiscountAmount: string }) =>
        sum + Number(i.lineDiscountAmount),
      0,
    );
    expect(discSum.toFixed(2)).toBe("10.00");

    // Atomic oversell prevention leaves stock, bills, and customer balance untouched
    const billCountBefore = await db.bill.count({
      where: { businessId: shopId },
    });
    const oversellRes = await post(`${shop}/bills`, staffCookie)
      .send({
        clientRequestId: "bill-oversell-001",
        items: [
          { storeProductId: exclId, qty: "1" }, // plenty left (8)
          { storeProductId: inclId, qty: "99" }, // exceeds available (8)
        ],
        payments: [{ method: "UDHAAR", amount: "11787.00" }],
        customerId,
      })
      .expect(409);
    expect(oversellRes.body.error.code).toBe("INSUFFICIENT_STOCK");
    expect(oversellRes.body.error.message).toContain("Soap Pack");
    expect(
      await db.bill.count({ where: { businessId: shopId } }),
    ).toBe(billCountBefore);
    const exclAfter = await db.storeProduct.findUnique({
      where: { id: exclId },
    });
    expect(exclAfter?.currentQty.toString()).toBe("8");
    const custAfter = await db.customer.findUnique({
      where: { id: customerId },
    });
    expect(custAfter?.currentBalance.toFixed(2)).toBe("40.00");

    // Recent bills searchable by customer name for EMPLOYEE
    const recent = await api
      .get(`${shop}/bills?q=Ramesh`)
      .set("Cookie", staffCookie)
      .expect(200);
    expect(recent.body.data.bills.length).toBe(1);
    expect(recent.body.data.bills[0].billNumber).toBe("INV-0001");
  } finally {
    await db.$disconnect();
  }
}, 45000);
