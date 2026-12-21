import { it, expect } from "vitest";
import request from "supertest";
import { resolve } from "node:path";
import { withWeb } from "../src/web.js";
import express from "express";
it("serves client deep links while keeping missing API routes out of the SPA", async () => {
  const api = express();
  api.get("/api/v1/health", (_, res) => res.json({ ok: true }));
  const web = request(withWeb(api, resolve("../frontend")));
  for (const route of [
    "/",
    "/register",
    "/billing",
    "/cash-close",
    "/settings",
    "/invoices",
    "/books",
    "/reset-password",
  ]) {
    const page = await web.get(route).expect(200);
    expect(page.text).toContain('id="root"');
  }
  await web.get("/api/v1/health").expect(200, { ok: true });
  await web.get("/api/v1/unknown").expect(404);
  await web.get("/.env").expect(404);
});
