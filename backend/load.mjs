import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";

// Test-only report history, never called by the server.
export async function runLoad(db, clients, businessId, root) {
  const year = new Date().getUTCFullYear() - 1;
  const { actorId } = await db.sale.findFirstOrThrow({ where: { businessId } });
  const products = await db.product.findMany({
    where: { businessId },
    select: { id: true, sku: true },
  });
  for (let batch = 0; batch < 10; batch++) {
    const sales = Array.from({ length: 500 }, (_, j) => {
      const n = batch * 500 + j;
      return {
        id: randomUUID(),
        requestId: randomUUID(),
        number: "FIX-" + n,
        businessId,
        actorId,
        customer: "Fixture",
        fingerprint: randomUUID(),
        seller: "Fixture",
        total: "20",
        paid: "0",
        createdAt: new Date(Date.UTC(year, 0, 1 + (n % 365), 10)),
      };
    });
    const items = sales.map(({ id }, j) => {
      const p = products[(batch * 500 + j) % products.length];
      return {
        businessId,
        saleId: id,
        productId: p.id,
        name: p.sku,
        sku: p.sku,
        unit: "kg",
        quantity: 1,
        price: 20,
        cost: 7,
        discount: 0,
        taxRate: 0,
        tax: 0,
        amount: 20,
      };
    });
    await db.$transaction([
      db.sale.createMany({ data: sales }),
      db.saleItem.createMany({ data: items }),
    ]);
  }
  const date = new Date().toLocaleDateString("sv-SE", {
    timeZone: "Asia/Kolkata",
  });
  const drawerStart = performance.now();
  const drawer = await clients[0].request.get(root + "/galla?date=" + date);
  assert.equal(drawer.status(), 200);
  const daily = (await drawer.json()).data;
  assert.equal(daily.live.expected.cash, "120.00");
  console.log(
    "Drawer after 5000 historical invoices, ms",
    Math.round(performance.now() - drawerStart),
  );
  await drawer.dispose();
  const probe = await clients[0].request.get(
    new URL("/api/v1/health", root).href,
  );
  const reset = Number(probe.headers()["x-ratelimit-reset"]);
  assert.ok(Number.isFinite(reset));
  await wait(Math.max(0, reset * 1000 - Date.now()) + 1100);
  const start = performance.now(),
    times = [];
  for (let round = 0; round < 16; round++) {
    await wait(Math.max(0, start + round * 4000 - performance.now()));
    await Promise.all(
      clients.map(async (client) => {
        const begin = performance.now();
        const response = await client.request.get(
          root + "/analytics?period=year&date=" + year + "-12-31",
        );
        assert.equal(response.status(), 200);
        const { data } = await response.json();
        assert.equal(data.summary.revenue, "100000.00");
        assert.equal(data.summary.gross, "65000.00");
        assert.equal(data.ranking.length, 1000);
        times.push(Math.round(performance.now() - begin));
        await response.dispose();
      }),
    );
  }
  times.sort((a, b) => a - b);
  console.log("5000 invoices, 1000 products, 4 managers", {
    seconds: Math.round((performance.now() - start) / 1000),
    reads: times.length,
    p50: times[31],
    p95: times[60],
    max: times.at(-1),
  });
}
