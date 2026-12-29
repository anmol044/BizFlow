import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer as httpsServer } from "node:https";
import { fixtureCert } from "./fixture-cert.mjs";
import { createServer } from "node:http";
import { once } from "node:events";
import assert from "node:assert/strict";
import express from "express";
import { withWeb } from "./src/web.ts";
import { database } from "./src/database.ts";
import sharp from "sharp";
import { chromium, firefox, webkit } from "playwright-core";
import { createApp } from "./src/app.ts";
import { token } from "./src/auth.ts";

const url = new URL(process.env.TEST_DATABASE_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/bizflow_test");
assert.equal(url.href, process.env.DATABASE_URL);
const work = mkdtempSync(join(tmpdir(), "bizflow-check-"));
const dist = join(work, "web");
execFileSync(
  process.execPath,
  ["node_modules/vite/bin/vite.js", "build", "--outDir", dist],
  {
    cwd: resolve("../frontend"),
    env: { ...process.env, VITE_API_URL: "" },
    windowsHide: true,
    stdio: "inherit",
  },
);
const web = express();
// WebKit upgrades subresource URLs under Helmet's production CSP.
const extra = process.env.BIZFLOW_EXTRA_ENGINES === "1";
const pem = extra ? fixtureCert() : null;
const server = pem
  ? httpsServer({ key: pem, cert: pem }, web)
  : createServer(web);
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin =
  (extra ? "https" : "http") + "://127.0.0.1:" + server.address().port;
const db = database(process.env.DATABASE_URL);
let browser;
try {
  let app;
  web.use((req, res, next) => app(req, res, next));
  console.log("Screenshots", work);
  const channels =
    process.env.BIZFLOW_EXTRA_ENGINES === "1"
      ? ["firefox", "webkit"]
      : ["chrome", "msedge"];
  for (const channel of channels) {
    app = withWeb(
      createApp(db, origin, { secret: token(), deliver: async () => {} }),
      dist,
    );

    browser =
      channel === "firefox"
        ? await firefox.launch()
        : channel === "webkit"
          ? await webkit.launch()
          : await chromium.launch({
              channel,
              headless: true,
              chromiumSandbox: true,
            });
    const page = await browser.newPage({ ignoreHTTPSErrors: extra });
    assert.equal(
      (await page.request.get(origin + "/api/v1/unknown")).status(),
      404,
    );
    assert.equal(
      (await page.request.get(origin + "/reset-password")).status(),
      200,
    );
    page.on("response", (r) => {
      if (r.status() === 429)
        errors.push("Rate limited: " + new URL(r.url()).pathname);
    });
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const button = (name) => page.getByRole("button", { name, exact: true });
    let apiCalls = 0;
    const countRequest = (req) => {
      if (new URL(req.url()).pathname.startsWith("/api/")) apiCalls++;
    };
    page.on("request", countRequest);
    await page.goto(origin);
    await page.locator("#pay").waitFor();
    await page.locator(".plus").first().click();
    assert.match(
      await page.locator(".item small").first().textContent(),
      /120.*2/,
    );
    await button("Udhaar").click();
    await page.locator("#pay").click();
    assert.match(await page.locator("#message").textContent(), /Udhaar .*329/);
    await page.locator("#expense").click();
    await page.locator("#undo").click();
    assert.match(await page.locator("#message").textContent(), /Udhaar .*0/);
    await page.locator("#closeDay").click();
    await page.locator(".fine button").click();
    await page.locator("input[type=range]").nth(1).press("Home");
    for (const width of [320, 375, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 950 });
      for (const lang of ["1", "2", "0"]) {
        await page.selectOption("select", lang);
        await page.evaluate(() => document.fonts.ready);
        assert.equal(
          await page.locator("html").getAttribute("lang"),
          ["en-IN", "hi", "gu"][+lang],
        );
        assert.equal(await page.locator("#hours").textContent(), "0.0");
        assert.ok(
          (await page.evaluate(() => document.documentElement.scrollWidth)) <=
            width,
          "landing overflow " + width + " " + lang,
        );
      }
    }
    await page.goto(origin);
    await page.locator("#pay").waitFor();
    for (const width of [1440, 375]) {
      await page.setViewportSize({ width, height: 950 });
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: join(work, channel + "-landing-" + width + ".png"),
        fullPage: true,
        animations: "disabled",
      });
    }
    page.off("request", countRequest);
    assert.equal(apiCalls, 0);
    await page.locator(".signin").click();
    await button("Sign in").waitFor();
    await page.goto(origin);
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.locator("header a.pill").click();
    await button("Create account").waitFor();
    await page.waitForURL("**/dashboard?register=1");
    await page.locator("[name=name]").fill("Tester");
    await page.getByLabel("Email").fill(crypto.randomUUID() + "@example.com");
    await page.getByLabel("Password", { exact: true }).fill(token());
    await button("Create account").click();
    await page.getByLabel("Business name").fill("Browser Store");
    await button("Create business").click();
    const id = await page.getByLabel("Business", { exact: true }).inputValue();
    const root = origin + "/api/v1/businesses/" + id;
    const response = await page.request.post(root + "/inventory/products", {
      headers: { Origin: origin },
      data: {
        name: "Tea",
        sku: "TEA",
        barcode: "",
        category: "Tea",
        unit: "kg",
        stock: "5",
        minimum: "1",
        sellingPrice: "20",
        purchasePrice: "7",
      },
    });
    assert.equal(response.status(), 201);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(origin + "/sales");
    await button("Add Tea").click();
    await button("Issue invoice").click();
    await page.getByText("Download PDF").first().waitFor();
    assert.equal(
      (
        await db.product.findFirstOrThrow({ where: { businessId: id } })
      ).stock.toString(),
      "4",
    );
    await button("Open menu").press("Enter");
    await page.locator("dialog[open]").waitFor();
    await page.keyboard.press("Escape");
    await page.locator("dialog[open]").waitFor({ state: "hidden" });
    for (const [route, ready] of [
      ["dashboard", "Sales report"],
      ["inventory", "Products · 1"],
      ["customers", "Customer profiles"],
      ["suppliers", "Supplier directory"],
      ["purchases", "Purchase orders"],
      ["settings", "Team members"],
      ["sales", "Add Tea"],
      ["analytics", "Top products by net sales"],
      ["insights", "Review thresholds"],
      ["expenses", "Operating expenses"],
      ["accounting", "Owner controls"],
      ["galla", "Count notes and coins"],
    ]) {
      await page.goto(origin + "/" + route);
      if (route === "sales") {
        await button(ready).waitFor();
        await page.getByLabel("Search products").fill("missing");
        await button("Search").click();
        await page.getByText(/No products match/).waitFor();
        await page.getByLabel("Search products").fill("");
        await button(ready).waitFor();
      } else await page.getByText(ready, { exact: true }).first().waitFor();
      if (route === "dashboard") {
        await button("BF-000001").waitFor();
        await page.getByLabel("Payment status").selectOption("credit");
        await page.getByText("No matching invoices.").waitFor();
        await page.getByLabel("Payment status").selectOption("paid");
        await page.getByRole("searchbox").fill("Tea");
        await button("Search transactions").click();
        await button("BF-000001").click();
        await page.getByText("Download PDF").first().waitFor();
        await button("← Recent transactions").click();
        await page.getByLabel("Sales period").selectOption("month");
        await page.getByText("Top categories").waitFor();
      }
      if (route === "analytics") {
        const statement = page.getByRole("region", {
          name: "Operating profit statement",
        });
        await statement
          .getByText("Estimated operating profit", { exact: true })
          .waitFor();
        const download = page.waitForEvent("download");
        await button("Export CSV").click();
        const report = await download;
        assert.match(
          report.suggestedFilename(),
          /^Operating-profit-statement-/,
        );
        const stream = await report.createReadStream();
        let content = "";
        for await (const chunk of stream) content += chunk.toString("utf8");
        assert.ok(content.includes('"Estimated operating profit","13.00"'));
      }
      if (route === "galla") {
        await page.locator(".cash-units input").first().fill("2");
        await page
          .locator(".cash-count output")
          .filter({ hasText: "1,000.00" })
          .waitFor();
        await button("Clear counts").click();
        await page.getByLabel("Opening cash").fill("100");
        await button("Save opening").click();
        await page.getByLabel("Counted cash").fill("99");
        await page.getByLabel("Drawer action").selectOption("OPEN");
        assert.equal(await page.getByLabel("Opening cash").inputValue(), "");
        await page.getByLabel("Drawer action").selectOption("CLOSE");
        await page.getByLabel("Counted cash").fill("120");
        await page.getByLabel("Actual net UPI").fill("0");
        await page.getByLabel("Actual net card").fill("0");
        await page.getByLabel("Explanation").fill("Browser count");
        await button("Confirm daily close").click();
        await page.getByText("Day closed", { exact: true }).waitFor();
        await page.getByLabel("Explanation").fill("Review count");
        await button("Confirm reopening").click();
        await page.getByText("Drawer open", { exact: true }).waitFor();
      }
      if (route === "accounting") {
        const choose = page.getByRole("combobox", {
          name: "Statement",
          exact: true,
        });
        await choose.selectOption("Trial balance");
        await page
          .getByRole("region", { name: "Trial balance" })
          .getByText("Totals")
          .waitFor();
        await button("New journal").click();
        await page.getByLabel("Journal type").selectOption("OPENING");
        await page
          .getByRole("combobox", { name: "Account 1", exact: true })
          .selectOption("STOCK");
        await page
          .getByRole("combobox", { name: "Account 2", exact: true })
          .selectOption("CAPITAL");
        await page.getByLabel("Amount 1 (₹)").fill("35.00");
        await page.getByLabel("Amount 2 (₹)").fill("35.00");
        await page
          .getByLabel("Reason or reference")
          .fill("Verified initial stock");
        await page.getByLabel(/I checked this entry/).check();
        await button("Post journal").click();
        await page.getByText("Journal posted.").waitFor();
        await choose.selectOption("Reconciliation");
        await page.getByText("Inventory at current product costs").waitFor();
        assert.equal(
          await page
            .getByRole("row")
            .filter({ hasText: "Inventory at current product costs" })
            .locator("td")
            .last()
            .textContent(),
          "₹0.00",
        );
        await page.getByText("Close month", { exact: true }).click();
        await page.getByLabel("Reason for period change").fill("Browser test");
        await button("Confirm close").click();
        await page.getByText(/Closed snapshot/).waitFor();
        assert.equal(await button("New journal").count(), 0);
        await page.getByText("Reopen month", { exact: true }).click();
        await page
          .getByLabel("Reason for period change")
          .fill("Resume posting");
        await button("Confirm reopening").click();
        await button("New journal").waitFor();
        await choose.selectOption("Balance sheet");
      }
      if (route === "expenses") {
        await button("+ Expense").click();
        await page.getByLabel("Category · choose or create").fill("Transport");
        await page.getByLabel("Subcategory").fill("Delivery");
        await page.getByLabel("Amount (₹)").fill("15.99");
        await page
          .getByLabel("Description", { exact: true })
          .fill("Courier receipt");
        const buffer = await sharp({
          create: { width: 16, height: 16, channels: 3, background: "white" },
        })
          .png()
          .toBuffer();
        await page
          .locator('input[type="file"]')
          .setInputFiles({ name: "proof.png", mimeType: "image/png", buffer });
        await button("Record expense").click();
        await page.getByText("Expense posted.").waitFor();
        await button("View receipt").click();
        const image = page.getByAltText("Attached expense receipt");
        await image.waitFor();
        await image.evaluate((el) => el.decode());
        await button("Use as template").click();
        assert.equal(await page.getByLabel("Amount (₹)").inputValue(), "15.99");
        await button("Cancel").click();
        const download = page.waitForEvent("download");
        await button("Export filtered CSV").click();
        assert.match((await download).suggestedFilename(), /^expenses-/);
        await page.getByText("Void expense", { exact: true }).click();
        await page.getByLabel("Void reason").fill("Wrong amount");
        await button("Confirm void").click();
        await page.getByText(/Voided by/).waitFor();
        await button("+ Expense").click();
      }
      if (route === "settings")
        await page.getByText("Tester", { exact: true }).waitFor();
      if (route === "insights") await page.getByText("Overdue today").waitFor();
      for (const width of [320, 375, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate(() => document.fonts.ready);
        if (route === "inventory" && width === 320) {
          const list = page.getByRole("region", { name: "Product list" });
          await list.focus();
          assert.ok(
            await list.evaluate(
              (el) =>
                el === document.activeElement &&
                el.scrollWidth > el.clientWidth,
            ),
          );
          await list.press("ArrowRight");
          await page.waitForFunction(
            () => document.querySelector(".inventory-scroll")?.scrollLeft > 0,
          );
          await list.evaluate((el) => (el.scrollLeft = 0));
        }
        if (route === "dashboard") {
          await page
            .locator(".recharts-bar-rectangle path")
            .last()
            .waitFor({ state: "visible" });
          await page.getByText("View sales figures").click();
          await page
            .getByRole("columnheader", { name: "Period", exact: true })
            .waitFor();
          await page.getByText("View sales figures").click();
        }
        if (route === "analytics") {
          const chart = page.locator(".recharts-wrapper").first();
          await chart.hover();
          await page.locator(".recharts-default-tooltip").first().waitFor();
          await page.mouse.move(0, 0);
        }
        await page.screenshot({
          path: join(
            work,
            channel + "-" + (route || "dashboard") + "-" + width + ".png",
          ),
          fullPage: true,
          animations: "disabled",
        });
        const actual = await page.evaluate(
          () => document.documentElement.scrollWidth,
        );
        if (actual > width)
          console.log(
            "Overflow",
            channel,
            route,
            width,
            await page.evaluate(() =>
              Array.from(document.querySelectorAll("main *"))
                .filter(
                  (el) => el.getBoundingClientRect().right > innerWidth + 1,
                )
                .slice(0, 8)
                .map((el) => [
                  el.tagName,
                  el.className,
                  el.getBoundingClientRect().right,
                ]),
            ),
          );
        assert.ok(
          actual <= width,
          route + " overflow " + actual + " at " + width,
        );
      }
    }
    if (channel === "chrome")
      for (const size of [1, 1000]) {
        if (size > 1) {
          const { categoryId } = await db.product.findFirstOrThrow({
            where: { businessId: id },
          });
          await db.product.createMany({
            data: Array.from({ length: size - 1 }, (_, i) => ({
              businessId: id,
              categoryId,
              sku: "LOAD" + i,
              name: "Item " + i,
              unit: "kg",
              stock: 5,
            })),
          });
        }
        const timings = [];
        for (let i = 0; i < 10; i++) {
          const start = performance.now();
          const r = await page.request.get(root + "/analytics");
          assert.equal(r.status(), 200);
          const { data } = await r.json();
          assert.equal(data.summary.gross, "13.00");
          assert.equal(data.forecasts.length, size);
          timings.push(Math.round(performance.now() - start));
        }
        console.log(
          "Analytics ms for products",
          size,
          timings.sort((a, b) => a - b),
        );
      }
    if (channel === "chrome") {
      // Browser and load-test clients share a loopback IP. Reserve a full
      // window for the 8 auth calls and 20 parallel-read requests.
      const budget = await page.request.get(origin + "/api/v1/health");
      assert.equal(budget.status(), 200);
      const headers = budget.headers();
      if (Number(headers["x-ratelimit-remaining"]) < 28) {
        const reset = Number(headers["x-ratelimit-reset"]) * 1000;
        await new Promise((resolve) =>
          setTimeout(resolve, Math.max(0, reset - Date.now() + 500)),
        );
      }
      const clients = await Promise.all(
        Array.from({ length: 4 }, async () => {
          const client = await browser.newContext();
          const email = crypto.randomUUID() + "@example.com",
            password = token();
          const auth = async (action, data) => {
            const r = await client.request.post(
              origin + "/api/v1/auth/" + action,
              { headers: { Origin: origin }, data },
            );
            assert.ok(r.ok(), action + " returned " + r.status());
            return (await r.json()).data;
          };
          const user = await auth("register", {
            name: "Manager",
            email,
            password,
          });
          await db.businessMember.create({
            data: { businessId: id, userId: user.id, role: "MANAGER" },
          });
          await auth("login", { email, password });
          return client;
        }),
      );
      const times = [];
      for (let round = 0; round < 5; round++)
        await Promise.all(
          clients.map(async (client) => {
            const start = performance.now();
            const r = await client.request.get(root + "/analytics");
            assert.equal(r.status(), 200);
            const { data } = await r.json();
            assert.equal(data.summary.gross, "13.00");
            assert.equal(data.forecasts.length, 1000);
            times.push(Math.round(performance.now() - start));
          }),
        );
      console.log(
        "Concurrent reads ms",
        times.sort((a, b) => a - b),
      );
      if (process.env.BIZFLOW_LOAD === "1") {
        await page.close();
        const { runLoad } = await import("./load.mjs");
        await runLoad(db, clients, id, root);
      }
      await Promise.all(clients.map((c) => c.close()));
    }
    assert.deepEqual(errors, []);
    console.log(channel, "browser checks passed");
    await browser.close();
    browser = undefined;
  }
} finally {
  await browser?.close();
  server.close();
  await db.$disconnect();
}
const pg = (cmd, args) =>
  execFileSync(
    cmd,
    ["-h", url.hostname, "-p", url.port, "-U", url.username, ...args],
    {
      env: { ...process.env, PGPASSWORD: url.password },
      encoding: "utf8",
      windowsHide: true,
    },
  );
const archive = join(work, "fixture.dump");
pg("pg_dump", ["-Fc", "-f", archive, "bizflow_test"]);
pg("createdb", ["bizflow_restore"]);
pg("pg_restore", [
  "--exit-on-error",
  "--single-transaction",
  "-d",
  "bizflow_restore",
  archive,
]);
const sql = (db, q) =>
  pg("psql", ["-XAt", "-v", "ON_ERROR_STOP=1", "-d", db, "-c", q]).trim();
const snapshot = (db) => {
  const tables = sql(
    db,
    "SELECT quote_ident(tablename) FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
  ).split(/\r?\n/);
  const counts = sql(
    db,
    tables
      .map(
        (t) =>
          "SELECT count(*),md5(string_agg(row_to_json(r)::text, chr(10) ORDER BY row_to_json(r)::text)) FROM public." +
          t +
          " r",
      )
      .join(";"),
  );
  const constraints = sql(
    db,
    "SELECT conrelid::regclass,conname,pg_get_constraintdef(oid),convalidated FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY conname,conrelid::regclass::text",
  );
  // PostgreSQL 17 flattens the first BETWEEN conjunction on dump/restore.
  // Accept only this exact equivalent grouping. Keep every predicate and validation flag.
  const grouped =
    '"SaleItem"|SaleItem_check1|CHECK ((((returned >= (0)::numeric) AND (returned <= quantity)) AND ((damaged >= (0)::numeric) AND (damaged <= returned))))|t';
  const flat =
    '"SaleItem"|SaleItem_check1|CHECK (((returned >= (0)::numeric) AND (returned <= quantity) AND ((damaged >= (0)::numeric) AND (damaged <= returned))))|t';
  return {
    tables,
    counts,
    constraints: constraints
      .split(/\r?\n/)
      .map((line) => (line === grouped ? flat : line)),
  };
};
const before = snapshot("bizflow_test");
assert.ok(before.tables.length > 1 && before.constraints.length > 0);
assert.deepEqual(snapshot("bizflow_restore"), before);
console.log("Restored tables and constraints verified", before.tables.length);
