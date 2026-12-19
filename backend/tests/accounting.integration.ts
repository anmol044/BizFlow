import { PrismaClient } from "@prisma/client";
import { it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { token } from "../src/auth.js";

it("balances double-entry accounting across full purchase/sale/COGS/expense/adjustment lifecycle and enforces RBAC", async () => {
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
    const email = crypto.randomUUID() + "@example.com";
    const ownerPass = token();
    await post(auth + "register")
      .send({ name: "Books Owner", email, password: ownerPass })
      .expect(201);
    const ownerCookie = cookies(
      await post(auth + "login")
        .send({ identifier: email, password: ownerPass })
        .expect(200),
    );
    const shopRes = await post(shops, ownerCookie)
      .send({ name: "Ledger Store" })
      .expect(201);
    const shopId = shopRes.body.data.id as string;
    const shop = `${shops}/${shopId}`;

    // Create MANAGER and EMPLOYEE for RBAC verification.
    const mgrUser = "mgr_" + crypto.randomUUID().slice(0, 8);
    const mgrPass = token();
    await post(`${shop}/staff`, ownerCookie)
      .send({
        name: "Manager One",
        username: mgrUser,
        password: mgrPass,
        role: "MANAGER",
      })
      .expect(201);
    const mgrCookie = cookies(
      await post(auth + "login")
        .send({ identifier: mgrUser, password: mgrPass })
        .expect(200),
    );

    const empUser = "emp_" + crypto.randomUUID().slice(0, 8);
    const empPass = token();
    await post(`${shop}/staff`, ownerCookie)
      .send({
        name: "Staff One",
        username: empUser,
        password: empPass,
        role: "EMPLOYEE",
      })
      .expect(201);
    const empCookie = cookies(
      await post(auth + "login")
        .send({ identifier: empUser, password: empPass })
        .expect(200),
    );

    // Enable GST-registered mode.
    await patch(`${shop}/accounting/settings`, ownerCookie)
      .send({ isGstRegistered: true })
      .expect(200);

    // Create a store product with 0 stock & no initial cost so purchases drive avgUnitCost cleanly.
    const createdProd = await post(`${shop}/inventory/stock-in`, ownerCookie)
      .send({
        mode: "NEW_PACKAGED",
        brand: "Acme",
        name: "Oil Pack",
        packLabel: "1 L",
        baseUnit: "pcs",
        qty: "1",
        sellingPrice: "120.00",
        gstRatePct: "5",
        priceIsTaxInclusive: true,
      })
      .expect(201);
    const prodId = createdProd.body.data.product.id as string;
    // Remove the 1 unpriced placeholder unit so product starts at 0 qty cleanly.
    await post(`${shop}/products/${prodId}/adjust`, ownerCookie)
      .send({ reason: "ADJUSTMENT", deltaQty: "-1", note: "Reset to zero" })
      .expect(200);

    // Create supplier + customer.
    const supplierRes = await post(`${shop}/suppliers`, ownerCookie)
      .send({ name: "Metro Wholesale", phone: "9988776655" })
      .expect(201);
    const supplierId = supplierRes.body.data.id as string;

    const custRes = await post(`${shop}/customers`, ownerCookie)
      .send({ name: "Raju", phone: "9123456780" })
      .expect(201);
    const customerId = custRes.body.data.id as string;

    // 1. Owner adds ₹50,000 opening capital (Cash).
    await post(`${shop}/accounting/entries`, ownerCookie)
      .send({ type: "OWNER_CAPITAL", account: "CASH", amount: "50000.00" })
      .expect(201);

    // 2. GST-registered purchase: 10 units @ ₹80 + 5% GST (₹500 Cash + ₹340 Credit).
    const pur1 = await post(`${shop}/purchases`, mgrCookie)
      .send({
        clientRequestId: "acc-pur-1",
        supplierId,
        items: [
          {
            storeProductId: prodId,
            qty: "10",
            unitCost: "80",
            costIsTaxInclusive: false,
            gstRatePct: "5",
          },
        ],
        payments: [
          { method: "CASH", amount: "500.00" },
          { method: "CREDIT", amount: "340.00" },
        ],
      })
      .expect(201);
    expect(pur1.body.data.grandTotal).toBe("840.00");
    expect(pur1.body.data.paymentStatus).toBe("PARTIAL");

    let bs = (await get(`${shop}/accounting/balance-sheet`, ownerCookie).expect(200)).body.data;
    const findAmt = (list: Array<{ code: string; amount: string }>, code: string) =>
      list.find((x) => x.code === code)?.amount;
    expect(bs.isBalanced).toBe(true);
    expect(bs.balanceDiff).toBe("0.00");
    expect(findAmt(bs.assets, "1200")).toBe("800.00");
    expect(findAmt(bs.assets, "1300")).toBe("40.00");
    expect(findAmt(bs.liabilities, "2010")).toBe("340.00");
    // No expense / COGS posted by purchase.
    const pnlAfterPur = (
      await get(`${shop}/accounting/profit-and-loss`, ownerCookie).expect(200)
    ).body.data;
    expect(pnlAfterPur.cogs).toBe("0.00");
    expect(pnlAfterPur.totalOperatingExpenses).toBe("0.00");

    // 3. Second purchase: 10 units @ ₹90 ex-GST (₹945 total) Cash -> avgUnitCost = ₹85.0000, Inventory = ₹1,700.00.
    const pur2 = await post(`${shop}/purchases`, ownerCookie)
      .send({
        clientRequestId: "acc-pur-2",
        items: [
          {
            storeProductId: prodId,
            qty: "10",
            unitCost: "90",
            costIsTaxInclusive: false,
            gstRatePct: "5",
          },
        ],
        payments: [{ method: "CASH", amount: "945.00" }],
      })
      .expect(201);
    expect(pur2.body.data.grandTotal).toBe("945.00");
    const prodRow = await db.storeProduct.findUniqueOrThrow({ where: { id: prodId } });
    expect(prodRow.avgUnitCost?.toFixed(4)).toBe("85.0000");

    bs = (await get(`${shop}/accounting/balance-sheet`, ownerCookie).expect(200)).body.data;
    expect(findAmt(bs.assets, "1200")).toBe("1700.00");

    // 4. Sell 6 units @ ₹120 MRP incl. 5% GST (₹360 UPI + ₹360 Udhaar).
    await post(`${shop}/bills`, empCookie)
      .send({
        clientRequestId: "acc-bill-1",
        customerId,
        items: [{ storeProductId: prodId, qty: "6" }],
        payments: [
          { method: "UPI", amount: "360.00" },
          { method: "UDHAAR", amount: "360.00" },
        ],
      })
      .expect(201);

    bs = (await get(`${shop}/accounting/balance-sheet`, ownerCookie).expect(200)).body.data;
    expect(bs.isBalanced).toBe(true);
    expect(findAmt(bs.assets, "1200")).toBe("1190.00");
    expect(bs.reconciliation.stockValuationCheck.subledgerBalance).toBe("1190.00");
    expect(bs.reconciliation.stockValuationCheck.variance).toBe("0.00");

    const pnlAfterSale = (
      await get(`${shop}/accounting/profit-and-loss`, ownerCookie).expect(200)
    ).body.data;
    expect(pnlAfterSale.revenue).toBe("685.71");
    expect(pnlAfterSale.cogs).toBe("510.00");
    expect(pnlAfterSale.grossProfit).toBe("175.71");

    // 5. Collect ₹200 Udhaar (Cash), pay ₹340 Supplier AP (UPI), log ₹150 TEA_SNACKS (Cash),
    //    log ₹500 STAFF_ADVANCE (Asset 1400!), void TEA_SNACKS, log 1 damaged unit (₹85),
    //    transfer ₹500 Cash -> Bank, record ₹200 Owner Drawing.
    await post(`${shop}/customers/${customerId}/payments`, empCookie)
      .send({
        clientRequestId: "acc-cpay-1",
        amount: "200.00",
        paymentMethod: "CASH",
      })
      .expect(201);

    await post(`${shop}/suppliers/${supplierId}/payments`, mgrCookie)
      .send({
        clientRequestId: "acc-spay-1",
        amount: "340.00",
        paymentMethod: "UPI",
      })
      .expect(201);

    const tea = await post(`${shop}/expenses`, empCookie)
      .send({
        clientRequestId: "acc-exp-tea",
        amount: "150.00",
        category: "TEA_SNACKS",
        paymentMethod: "CASH",
        note: "Shop tea",
      })
      .expect(201);
    const teaId = tea.body.data.id as string;

    await post(`${shop}/expenses`, empCookie)
      .send({
        clientRequestId: "acc-exp-adv",
        amount: "500.00",
        category: "STAFF_ADVANCE",
        paymentMethod: "CASH",
      })
      .expect(201);

    await post(`${shop}/expenses/${teaId}/void`, mgrCookie)
      .send({ reason: "Entered twice" })
      .expect(200);

    await post(`${shop}/products/${prodId}/adjust`, mgrCookie)
      .send({ reason: "DAMAGE", deltaQty: "-1", note: "Broken pack" })
      .expect(200);

    await post(`${shop}/accounting/entries`, ownerCookie)
      .send({
        type: "TRANSFER",
        fromAccount: "CASH",
        toAccount: "BANK",
        amount: "500.00",
      })
      .expect(201);

    await post(`${shop}/accounting/entries`, ownerCookie)
      .send({ type: "OWNER_DRAWING", account: "CASH", amount: "200.00" })
      .expect(201);

    bs = (await get(`${shop}/accounting/balance-sheet`, ownerCookie).expect(200)).body.data;
    expect(bs.isBalanced).toBe(true);
    expect(bs.balanceDiff).toBe("0.00");
    expect(findAmt(bs.assets, "1400")).toBe("500.00");
    expect(bs.reconciliation.stockValuationCheck.variance).toBe("0.00");
    expect(bs.reconciliation.arCheck.variance).toBe("0.00");
    expect(bs.reconciliation.apCheck.variance).toBe("0.00");

    const finalPnl = (
      await get(`${shop}/accounting/profit-and-loss`, ownerCookie).expect(200)
    ).body.data;
    // TEA_SNACKS voided (0), STAFF_ADVANCE is Asset (0), Stock Loss = ₹85.00.
    expect(finalPnl.totalOperatingExpenses).toBe("85.00");
    expect(finalPnl.netProfit).toBe("90.71");

    const tb = (
      await get(`${shop}/accounting/trial-balance`, ownerCookie).expect(200)
    ).body.data;
    expect(tb.isBalanced).toBe(true);
    expect(tb.totalDebits).toBe(tb.totalCredits);

    // 6. RBAC checks.
    await get(`${shop}/suppliers`, empCookie).expect(403);
    await get(`${shop}/purchases`, empCookie).expect(403);
    await get(`${shop}/accounting/balance-sheet`, empCookie).expect(403);
    await get(`${shop}/accounting/balance-sheet`, mgrCookie).expect(403);
    await get(`${shop}/accounting/profit-and-loss`, mgrCookie).expect(403);
    await get(`${shop}/accounting/trial-balance`, mgrCookie).expect(403);
    await get(`${shop}/accounting/journal`, mgrCookie).expect(403);

    // 7. Non-GST registered shop folds GST into landed Inventory & Revenue.
    const nonGstShopRes = await post(shops, ownerCookie)
      .send({ name: "Small Kirana" })
      .expect(201);
    const ngShop = `${shops}/${nonGstShopRes.body.data.id as string}`;
    const ngProdRes = await post(`${ngShop}/inventory/stock-in`, ownerCookie)
      .send({
        mode: "NEW_PACKAGED",
        brand: "Local",
        name: "Soap",
        packLabel: "100 g",
        baseUnit: "pcs",
        qty: "1",
        sellingPrice: "105.00",
        gstRatePct: "5",
        priceIsTaxInclusive: true,
      })
      .expect(201);
    const ngProdId = ngProdRes.body.data.product.id as string;
    await post(`${ngShop}/products/${ngProdId}/adjust`, ownerCookie)
      .send({ reason: "ADJUSTMENT", deltaQty: "-1", note: "Zero out" })
      .expect(200);
    await post(`${ngShop}/accounting/entries`, ownerCookie)
      .send({ type: "OWNER_CAPITAL", account: "CASH", amount: "5000.00" })
      .expect(201);
    await post(`${ngShop}/purchases`, ownerCookie)
      .send({
        clientRequestId: "ng-pur-1",
        items: [
          {
            storeProductId: ngProdId,
            qty: "2",
            unitCost: "50",
            costIsTaxInclusive: false,
            gstRatePct: "5",
          },
        ],
        payments: [{ method: "CASH", amount: "105.00" }],
      })
      .expect(201);
    const ngBs = (await get(`${ngShop}/accounting/balance-sheet`, ownerCookie).expect(200)).body.data;
    expect(ngBs.isBalanced).toBe(true);
    expect(findAmt(ngBs.assets, "1200")).toBe("105.00");
    expect(findAmt(ngBs.assets, "1300")).toBe("0.00");
    await post(`${ngShop}/bills`, ownerCookie)
      .send({
        clientRequestId: "ng-bill-1",
        items: [{ storeProductId: ngProdId, qty: "1" }],
        payments: [{ method: "CASH", amount: "105.00" }],
      })
      .expect(201);
    const ngPnl = (
      await get(`${ngShop}/accounting/profit-and-loss`, ownerCookie).expect(200)
    ).body.data;
    expect(ngPnl.revenue).toBe("105.00");
    expect(ngPnl.cogs).toBe("52.50");
  } finally {
    await db.$disconnect();
  }
}, 30000);
