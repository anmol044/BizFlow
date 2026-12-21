import {database} from "../src/database.js";

import { it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { token } from "../src/auth.js";
import { seedCatalog } from "../prisma/seedCatalog.js";

it("supports catalog search, stock-in deduplication, loose decimals, isolation, and RBAC", async () => {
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
    // Seed twice to verify idempotency and exact starter counts.
    const firstSeed = await seedCatalog(db);
    const secondSeed = await seedCatalog(db);
    expect(firstSeed.packagedProducts).toBe(77);
    expect(firstSeed.loosePresets).toBe(16);
    expect(firstSeed.products).toBe(93);
    expect(firstSeed.variants).toBe(226);
    expect(secondSeed.products).toBe(93);
    expect(secondSeed.variants).toBe(226);
    const productCountBefore = await db.catalogProduct.count();
    const variantCountBefore = await db.catalogVariant.count();
    expect(productCountBefore).toBe(93);
    expect(variantCountBefore).toBe(226);
    const looseCount = await db.catalogProduct.count({
      where: { isLoosePreset: true },
    });
    expect(looseCount).toBe(16);

    // Setup Owner A + Staff A + Owner B
    const makeOwner = async (name: string) => {
      const email = crypto.randomUUID() + "@example.com";
      const password = token();
      await post(auth + "register")
        .send({ name, email, password })
        .expect(201);
      const login = await post(auth + "login")
        .send({ identifier: email, password })
        .expect(200);
      const cookie = cookies(login);
      const shop = await post(shops, cookie)
        .send({ name: name + " Store" })
        .expect(201);
      return { cookie, shopId: shop.body.data.id as string };
    };
    const ownerA = await makeOwner("Inv Owner A");
    const ownerB = await makeOwner("Inv Owner B");
    const shopA = `${shops}/${ownerA.shopId}`;
    const shopB = `${shops}/${ownerB.shopId}`;

    const staffUsername = "inv_" + crypto.randomUUID().slice(0, 8);
    const staffPassword = token();
    await post(`${shopA}/staff`, ownerA.cookie)
      .send({
        name: "Inv Staff",
        username: staffUsername,
        password: staffPassword,
        role: "EMPLOYEE",
      })
      .expect(201);
    const staffCookie = cookies(
      await post(auth + "login")
        .send({ identifier: staffUsername, password: staffPassword })
        .expect(200),
    );

    // Catalog search by query, multi-token, loose presets & exact barcode
    const parleRes = await api
      .get("/api/v1/catalog/search?q=parle")
      .set("Cookie", ownerA.cookie)
      .expect(200);
    expect(parleRes.body.data.items.length).toBe(2);

    const multiRes = await api
      .get("/api/v1/catalog/search?q=tata%201")
      .set("Cookie", ownerA.cookie)
      .expect(200);
    expect(multiRes.body.data.items.length).toBeGreaterThanOrEqual(1);
    expect(
      multiRes.body.data.items.some(
        (p: { name: string }) => p.name === "Tata Salt",
      ),
    ).toBe(true);

    const exactRes = await api
      .get("/api/v1/catalog/search?barcode=2000000000015")
      .set("Cookie", ownerA.cookie)
      .expect(200);
    expect(exactRes.body.data.barcodeMatch.name).toBe(
      "Parle-G Original Gluco Biscuits",
    );
    expect(exactRes.body.data.barcodeMatch.variants[0].packLabel).toBe("50 g");

    const looseRes = await api
      .get("/api/v1/catalog/search?looseOnly=true")
      .set("Cookie", ownerA.cookie)
      .expect(200);
    expect(looseRes.body.data.items.length).toBe(16);
    expect(
      looseRes.body.data.items.every(
        (p: { variants: unknown[] }) => p.variants.length === 0,
      ),
    ).toBe(true);

    const searchRes = await api
      .get("/api/v1/catalog/search?q=maggi")
      .set("Cookie", ownerA.cookie)
      .expect(200);
    expect(searchRes.body.data.items.length).toBeGreaterThan(0);
    const maggi = searchRes.body.data.items[0];
    const variant = maggi.variants[0];
    expect(variant.barcode).toBeTruthy();

    const barcodeRes = await api
      .get(`/api/v1/catalog/search?barcode=${variant.barcode}`)
      .set("Cookie", ownerA.cookie)
      .expect(200);
    expect(barcodeRes.body.data.barcodeMatch.variants[0].id).toBe(variant.id);

    // EMPLOYEE forbidden from catalog search
    await api
      .get("/api/v1/catalog/search?q=maggi")
      .set("Cookie", staffCookie)
      .expect(403);

    // Stock-in CATALOG twice -> deduplicates onto same StoreProduct
    const firstIn = await post(`${shopA}/inventory/stock-in`, ownerA.cookie)
      .send({
        mode: "CATALOG",
        catalogVariantId: variant.id,
        qty: "10",
        sellingPrice: "14",
        lastPurchasePrice: "11.50",
        purchasePriceIsTaxInclusive: false,
        gstRatePct: "5",
        priceIsTaxInclusive: true,
        lowStockThreshold: "12",
      })
      .expect(201);
    expect(firstIn.body.data.created).toBe(true);
    const storeProductId = firstIn.body.data.product.id;

    const secondIn = await post(`${shopA}/inventory/stock-in`, ownerA.cookie)
      .send({
        mode: "CATALOG",
        catalogVariantId: variant.id,
        qty: "5",
        sellingPrice: "15",
        lastPurchasePrice: "12.00",
        purchasePriceIsTaxInclusive: false,
      })
      .expect(200);
    expect(secondIn.body.data.created).toBe(false);
    expect(secondIn.body.data.product.id).toBe(storeProductId);
    expect(secondIn.body.data.product.currentQty).toBe("15");
    expect(secondIn.body.data.product.sellingPrice).toBe("15.00");
    expect(secondIn.body.data.product.lastPurchasePrice).toBe("12.00");

    // Loose item with decimal quantity
    const looseIn = await post(`${shopA}/inventory/stock-in`, ownerA.cookie)
      .send({
        mode: "LOOSE",
        name: "Toor Dal",
        brand: "Unpolished",
        baseUnit: "kg",
        qty: "25.5",
        sellingPrice: "160",
        lastPurchasePrice: "138",
        gstRatePct: "0",
      })
      .expect(201);
    const looseId = looseIn.body.data.product.id;
    const looseRestock = await post(
      `${shopA}/inventory/stock-in`,
      ownerA.cookie,
    )
      .send({
        mode: "LOOSE",
        storeProductId: looseId,
        baseUnit: "kg",
        qty: "10.25",
        sellingPrice: "165",
        gstRatePct: "0",
      })
      .expect(200);
    expect(looseRestock.body.data.product.currentQty).toBe("35.75");

    // NEW_PACKAGED stays store-only (does NOT touch global CatalogProduct)
    const uniqueName = "Local Khakhra " + crypto.randomUUID().slice(0, 6);
    const newPack = await post(`${shopA}/inventory/stock-in`, ownerA.cookie)
      .send({
        mode: "NEW_PACKAGED",
        brand: "Home Kitchen",
        name: uniqueName,
        packLabel: "200 g",
        baseUnit: "pcs",
        qty: "8",
        sellingPrice: "60",
        gstRatePct: "5",
        priceIsTaxInclusive: true,
        trackExpiry: true,
        expiryDate: "2027-06-30",
      })
      .expect(201);
    expect(newPack.body.data.product.catalogVariantId).toBeNull();
    expect(await db.catalogProduct.count()).toBe(productCountBefore);

    // PATCH rejects currentQty
    await patch(`${shopA}/products/${storeProductId}`, ownerA.cookie)
      .send({ currentQty: 99 })
      .expect(400);
    await patch(`${shopA}/products/${storeProductId}`, ownerA.cookie)
      .send({ sellingPrice: "14.50", lowStockThreshold: "20" })
      .expect(200);

    // Adjust rejects negative by default, allows when flag set
    await post(`${shopA}/products/${storeProductId}/adjust`, ownerA.cookie)
      .send({ reason: "DAMAGE", deltaQty: "-20", note: "Too much" })
      .expect(409);
    const adjusted = await post(
      `${shopA}/products/${storeProductId}/adjust`,
      ownerA.cookie,
    )
      .send({ reason: "DAMAGE", deltaQty: "-2", note: "Crushed packets" })
      .expect(200);
    expect(adjusted.body.data.product.currentQty).toBe("13");

    // Movement history includes actor
    const history = await api
      .get(`${shopA}/products/${storeProductId}/movements`)
      .set("Cookie", ownerA.cookie)
      .expect(200);
    expect(history.body.data.length).toBe(3);
    expect(history.body.data[0].reason).toBe("DAMAGE");
    expect(history.body.data[0].createdBy.name).toBe("Inv Owner A");

    // EMPLOYEE sees products with purchase cost stripped and cannot mutate
    const staffList = await api
      .get(`${shopA}/products`)
      .set("Cookie", staffCookie)
      .expect(200);
    expect(staffList.body.data.length).toBe(3);
    for (const p of staffList.body.data) {
      expect(p.lastPurchasePrice).toBeUndefined();
      expect(p.purchasePriceIsTaxInclusive).toBeUndefined();
      expect(p.avgUnitCost).toBeUndefined();
    }
    await api.get(`${shopA}/suppliers`).set("Cookie", staffCookie).expect(403);
    await api.get(`${shopA}/purchases`).set("Cookie", staffCookie).expect(403);
    await post(`${shopA}/inventory/stock-in`, staffCookie)
      .send({
        mode: "LOOSE",
        name: "No",
        baseUnit: "kg",
        qty: "1",
        sellingPrice: "10",
      })
      .expect(403);
    await patch(`${shopA}/products/${storeProductId}`, staffCookie)
      .send({ sellingPrice: "1" })
      .expect(403);
    await post(`${shopA}/products/${storeProductId}/adjust`, staffCookie)
      .send({ reason: "ADJUSTMENT", deltaQty: "-1", note: "No" })
      .expect(403);
    await api
      .get(`${shopA}/products/${storeProductId}/movements`)
      .set("Cookie", staffCookie)
      .expect(403);

    // Cross-shop isolation
    await patch(`${shopB}/products/${storeProductId}`, ownerB.cookie)
      .send({ sellingPrice: "1" })
      .expect(404);
    await post(`${shopB}/products/${storeProductId}/adjust`, ownerB.cookie)
      .send({ reason: "DAMAGE", deltaQty: "-1", note: "Nope" })
      .expect(404);
    await api
      .get(`${shopB}/products/${storeProductId}/movements`)
      .set("Cookie", ownerB.cookie)
      .expect(404);
  } finally {
    await db.$disconnect();
  }
}, 45000);
