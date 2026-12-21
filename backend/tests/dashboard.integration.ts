import {database} from "../src/database.js";

import { it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { token } from "../src/auth.js";
import { formatIstDateKey } from "../src/invoices.js";

it("reconciles direct-method cash flow, home P&L, all 16 ratios, zero-denominator guards, and RBAC", async () => {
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
      .send({ name: "Dash Owner", email, password: ownerPass })
      .expect(201);
    const ownerCookie = cookies(
      await post(auth + "login")
        .send({ identifier: email, password: ownerPass })
        .expect(200),
    );

    const shopRes = await post(shops, ownerCookie)
      .send({ name: "Home Store" })
      .expect(201);
    const shopId = shopRes.body.data.id as string;
    const shop = `${shops}/${shopId}`;

    const mgrUser = "dmgr_" + crypto.randomUUID().slice(0, 8);
    const mgrPass = token();
    await post(`${shop}/staff`, ownerCookie)
      .send({
        name: "Mgr",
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

    const empUser = "demp_" + crypto.randomUUID().slice(0, 8);
    const empPass = token();
    await post(`${shop}/staff`, ownerCookie)
      .send({
        name: "Emp",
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

    const today = formatIstDateKey(new Date());

    // 4. Zero-denominator & short-history guards on brand-new shop (2-day window).
    const emptyHome = (
      await get(`${shop}/dashboard/home?from=${today}&to=${today}`, ownerCookie).expect(200)
    ).body.data;
    expect(emptyHome.ratios.grossMarginPct).toEqual({
      value: null,
      unit: "pct",
      statusNote: "NO_SALES",
    });
    expect(emptyHome.ratios.currentRatio).toEqual({
      value: null,
      unit: "ratio",
      statusNote: "NO_LIABILITIES",
    });
    expect(emptyHome.ratios.dsoDays).toEqual({
      value: null,
      unit: "days",
      statusNote: "NO_CREDIT_SALES",
    });
    expect(emptyHome.ratios.dioDays).toEqual({
      value: null,
      unit: "days",
      statusNote: "NO_COGS",
    });
    expect(emptyHome.ratios.inventoryTurnoverAnnualized).toEqual({
      value: null,
      unit: "ratio",
      statusNote: "INSUFFICIENT_HISTORY",
    });

    // Enable non-GST shop math for clean exact numbers (also check GST tax payment).
    const prodRes = await post(`${shop}/inventory/stock-in`, ownerCookie)
      .send({
        mode: "NEW_PACKAGED",
        brand: "Std",
        name: "Rice Bag",
        packLabel: "1 kg",
        baseUnit: "pcs",
        qty: "1",
        sellingPrice: "100.00",
        gstRatePct: "0",
        lowStockThreshold: "20",
      })
      .expect(201);
    const prodId = prodRes.body.data.product.id as string;
    await post(`${shop}/products/${prodId}/adjust`, ownerCookie)
      .send({ reason: "ADJUSTMENT", deltaQty: "-1", note: "Zero out" })
      .expect(200);

    const supRes = await post(`${shop}/suppliers`, ownerCookie)
      .send({ name: "Sup A" })
      .expect(201);
    const supplierId = supRes.body.data.id as string;

    const custRes = await post(`${shop}/customers`, ownerCookie)
      .send({ name: "Cust A" })
      .expect(201);
    const customerId = custRes.body.data.id as string;

    // 1. Opening Balance + Capital + Purchase (partial credit) + Sale (Cash/UPI/Udhaar) +
    //    Udhaar Collection + Supplier Payment + TEA_SNACKS + Voided TEA_SNACKS + STAFF_ADVANCE +
    //    TAX_PAYMENT + Drawing + Internal TRANSFER (1010 <-> 1020) + Damage (5020).
    await post(`${shop}/accounting/entries`, ownerCookie)
      .send({ type: "OPENING_BALANCE", cash: "1000.00", bank: "500.00", entryDate: today })
      .expect(201);
    await post(`${shop}/accounting/entries`, ownerCookie)
      .send({ type: "OWNER_CAPITAL", account: "CASH", amount: "2000.00", entryDate: today })
      .expect(201);

    // Buy 20 @ ₹50 = ₹1,000 (₹600 Cash + ₹400 Credit).
    await post(`${shop}/purchases`, ownerCookie)
      .send({
        clientRequestId: "dash-pur-1",
        supplierId,
        purchaseDate: today,
        items: [{ storeProductId: prodId, qty: "20", unitCost: "50", costIsTaxInclusive: false, gstRatePct: "0" }],
        payments: [
          { method: "CASH", amount: "600.00" },
          { method: "CREDIT", amount: "400.00" },
        ],
      })
      .expect(201);

    // Sell 10 @ ₹100 = ₹1,000 (₹400 Cash + ₹300 UPI + ₹300 Udhaar). COGS = ₹500.
    await post(`${shop}/bills`, empCookie)
      .send({
        clientRequestId: "dash-bill-1",
        customerId,
        items: [{ storeProductId: prodId, qty: "10" }],
        payments: [
          { method: "CASH", amount: "400.00" },
          { method: "UPI", amount: "300.00" },
          { method: "UDHAAR", amount: "300.00" },
        ],
      })
      .expect(201);

    // Collect ₹100 Udhaar (Cash).
    await post(`${shop}/customers/${customerId}/payments`, empCookie)
      .send({ clientRequestId: "dash-cpay-1", amount: "100.00", paymentMethod: "CASH" })
      .expect(201);

    // Pay ₹150 Supplier AP (UPI).
    await post(`${shop}/suppliers/${supplierId}/payments`, mgrCookie)
      .send({ clientRequestId: "dash-spay-1", amount: "150.00", paymentMethod: "UPI" })
      .expect(201);

    // TEA_SNACKS ₹50 (Cash) kept + ₹80 (Cash) voided.
    await post(`${shop}/expenses`, empCookie)
      .send({ clientRequestId: "dash-tea-keep", amount: "50.00", category: "TEA_SNACKS", paymentMethod: "CASH" })
      .expect(201);
    const voided = await post(`${shop}/expenses`, empCookie)
      .send({ clientRequestId: "dash-tea-void", amount: "80.00", category: "TEA_SNACKS", paymentMethod: "CASH" })
      .expect(201);
    await post(`${shop}/expenses/${voided.body.data.id}/void`, mgrCookie)
      .send({ reason: "Duplicate" })
      .expect(200);

    // STAFF_ADVANCE ₹200 (Cash) -> must NOT count as Operating Expense!
    await post(`${shop}/expenses`, empCookie)
      .send({ clientRequestId: "dash-adv-1", amount: "200.00", category: "STAFF_ADVANCE", paymentMethod: "CASH" })
      .expect(201);

    // GST tax payment ₹30 (Bank).
    await post(`${shop}/accounting/entries`, ownerCookie)
      .send({ type: "TAX_PAYMENT", account: "BANK", cashPaid: "30.00", inputGstOffset: "0.00", entryDate: today })
      .expect(201);

    // Owner Drawing ₹100 (Cash).
    await post(`${shop}/accounting/entries`, ownerCookie)
      .send({ type: "OWNER_DRAWING", account: "CASH", amount: "100.00", entryDate: today })
      .expect(201);

    // Internal TRANSFER ₹500 Cash -> Bank (combined cash flow delta = 0.00!).
    await post(`${shop}/accounting/entries`, ownerCookie)
      .send({ type: "TRANSFER", fromAccount: "CASH", toAccount: "BANK", amount: "500.00", entryDate: today })
      .expect(201);

    // Damage 1 unit (₹50 Stock Loss).
    await post(`${shop}/products/${prodId}/adjust`, mgrCookie)
      .send({ reason: "DAMAGE", deltaQty: "-1", note: "Torn bag" })
      .expect(200);

    // Verify Direct-Method Cash Flow.
    const cf = (
      await get(`${shop}/accounting/cash-flow?from=${today}&to=${today}`, ownerCookie).expect(200)
    ).body.data;
    expect(cf.isReconciled).toBe(true);
    expect(cf.drawerReconciled).toBe(true);
    expect(cf.openingAdjustments).toBe("1500.00");
    expect(cf.operating.cashAndDigitalSales).toBe("700.00");
    expect(cf.operating.udhaarCollected).toBe("100.00");
    expect(cf.operating.purchasesPaid).toBe("-600.00");
    expect(cf.operating.suppliersPaid).toBe("-150.00");
    expect(cf.operating.operatingExpensesPaid).toBe("-50.00"); // voided ₹80 reversed cleanly!
    expect(cf.operating.staffAdvancesNet).toBe("-200.00");
    expect(cf.operating.gstTaxPaid).toBe("-30.00");
    expect(cf.operating.netOperatingCashFlow).toBe("-230.00");
    expect(cf.financing.ownerCapitalIn).toBe("2000.00");
    expect(cf.financing.ownerDrawingsOut).toBe("-100.00");
    expect(cf.financing.netFinancingCashFlow).toBe("1900.00");
    expect(cf.drawerNetTransfer).toBe("-500.00");
    expect(cf.bankNetTransfer).toBe("500.00");
    // Expected Drawer: 1000 (open) + 2000 (cap) - 600 (pur) + 400 (sale) + 100 (udhaar) - 50 (tea) - 200 (adv) - 100 (draw) - 500 (xfer) = 2050.00
    expect(cf.closingDrawerCash).toBe("2050.00");
    expect(cf.expectedDrawerCash).toBe("2050.00");
    // Expected Bank: 500 (open) + 300 (UPI sale) - 150 (sup pay) - 30 (tax) + 500 (xfer) = 1120.00
    expect(cf.closingBankCash).toBe("1120.00");
    expect(cf.closingLiquidCash).toBe("3170.00");

    // 2. Home P&L matches /accounting/profit-and-loss exactly.
    const pnl = (
      await get(`${shop}/accounting/profit-and-loss?from=${today}&to=${today}`, ownerCookie).expect(200)
    ).body.data;
    const home = (
      await get(`${shop}/dashboard/home?from=${today}&to=${today}`, ownerCookie).expect(200)
    ).body.data;
    expect(home.profitAndLoss.revenue).toBe(pnl.revenue);
    expect(home.profitAndLoss.cogs).toBe(pnl.cogs);
    expect(home.profitAndLoss.grossProfit).toBe(pnl.grossProfit);
    expect(home.profitAndLoss.operatingCost).toBe(pnl.totalOperatingExpenses);
    expect(home.profitAndLoss.netProfit).toBe(pnl.netProfit);

    // 3. Ratios precision verification (1-day window):
    // netSales=1000, cogs=500, grossProfit=500, opCost=100 (50 tea + 50 loss), netProfit=400.
    // endingAR=200, udhaarIssued=300 => DSO = 200/300*1 = 0.7 days.
    // endingInv=450 (9 * 50), openInv=0 => DIO fallback = 450/500*1 = 0.9 days.
    // endingAP=250, creditPur=400 => DPO = 250/400*1 = 0.6 days.
    // CCC = 0.9 + 0.7 - 0.6 = 1.0 days.
    expect(home.ratios.grossMarginPct.value).toBe("50.00");
    expect(home.ratios.netProfitMarginPct.value).toBe("40.00");
    expect(home.ratios.operatingCostRatioPct.value).toBe("10.00");
    expect(home.ratios.cogsRatioPct.value).toBe("50.00");
    expect(home.ratios.shrinkageRatioPct.value).toBe("5.00");
    expect(home.ratios.dsoDays.value).toBe("0.7");
    expect(home.ratios.dioDays.value).toBe("0.9");
    expect(home.ratios.dioDays.usesFallback).toBe(true);
    expect(home.ratios.dpoDays.value).toBe("0.6");
    expect(home.ratios.cashConversionCycleDays.value).toBe("1.0");
    expect(home.ratios.cashRealizationPct.value).toBe("80.00");
    expect(home.ratios.breakEvenSales.value).toBe("200.00");
    expect(home.ratios.udhaarSharePct.value).toBe("30.00");
    expect(home.ratios.avgBillValue.value).toBe("1000.00");
    // Liabilities: 250 AP (tax payment made 2100 = -30, so totalLiab = 220.00)
    // Assets: 2050 + 1120 + 200 AR + 450 Inv + 200 Adv = 4020.00
    expect(home.ratios.currentRatio.value).toBe("18.27");
    expect(home.ratios.quickRatio.value).toBe("15.32");

    // 5. Role security: MANAGER & EMPLOYEE restrictions.
    await get(`${shop}/accounting/cash-flow`, mgrCookie).expect(403);
    await get(`${shop}/accounting/ratios`, mgrCookie).expect(403);
    await get(`${shop}/accounting/ratios`, empCookie).expect(403);
    await get(`${shop}/dashboard/home`, mgrCookie).expect(403);
    await get(`${shop}/dashboard/home`, empCookie).expect(403);
    await get(`${shop}/dashboard/operations`, empCookie).expect(403);

    const ratiosRes = (
      await get(`${shop}/accounting/ratios?from=${today}&to=${today}`, ownerCookie).expect(200)
    ).body.data;
    expect(ratiosRes.ratios).toEqual(home.ratios);

    const ops = (await get(`${shop}/dashboard/operations?date=${today}`, mgrCookie).expect(200)).body.data;
    expect(ops.todayBilled).toBe("1000.00");
    expect(ops.expectedDrawerCash).toBe("2050.00");
    expect(ops).not.toHaveProperty("cogs");
    expect(ops).not.toHaveProperty("grossProfit");
    expect(ops).not.toHaveProperty("netProfit");
    expect(ops).not.toHaveProperty("ratios");

    const staffHome = (await get(`${shop}/dashboard/staff-home`, empCookie).expect(200)).body.data;
    // Employee logged ₹50 tea (kept) + ₹80 tea (voided) + ₹200 staff advance = ₹250 non-voided own expenses today.
    expect(staffHome).toEqual({
      myBillsTodayCount: 1,
      myBilledTodayTotal: "1000.00",
      myExpensesTodayTotal: "250.00",
    });
    expect(staffHome).not.toHaveProperty("netProfit");
    expect(staffHome).not.toHaveProperty("lowStockCount");
    expect(staffHome).not.toHaveProperty("expectedDrawerCash");

    // Verify EMPLOYEE GET /expenses excludes owner/manager entries.
    await post(`${shop}/expenses`, ownerCookie)
      .send({
        clientRequestId: "dash-owner-exp",
        amount: "999.00",
        category: "UTILITIES",
        paymentMethod: "CASH",
      })
      .expect(201);
    const empExps = (await get(`${shop}/expenses`, empCookie).expect(200)).body.data;
    expect(empExps.summary.totalAmount).toBe("250.00");
    expect(empExps.expenses.every((e: { amount: string }) => e.amount !== "999.00")).toBe(true);

    // Check unused patch import kept intentional via settings route sanity check.
    await patch(`${shop}/accounting/settings`, ownerCookie)
      .send({ isGstRegistered: false })
      .expect(200);
  } finally {
    await db.$disconnect();
  }
}, 30000);
