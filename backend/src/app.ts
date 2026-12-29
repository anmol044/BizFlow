import { authentication, type Security } from "./auth.js";
import spec from "./openapi.json" with { type: "json" };
import express, { type RequestHandler } from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import type { PrismaClient } from "@prisma/client";
import { businesses } from "./business.js";
import { send, fail, errors } from "./http.js";
export function createApp(
  db: PrismaClient,
  origin: string,
  security: RequestHandler | Security,
) {
  const app = express();
  app.use(
    helmet(),
    cors({ origin, credentials: true }),
    rateLimit({
      windowMs: 60000,
      limit: 120,
      handler: (_req, res) => fail(res, 429, "RATE_LIMITED"),
    }),

    cookieParser(),
  );
  app.post(
    "/api/v1/businesses/:id/inventory/import",
    express.json({ limit: "128kb" }),
  );
  app.post(
    [
      "/api/v1/businesses/:id/operations/expenses",
      "/api/v1/businesses/:id/operations/expense-requests",
    ],
    express.json({ limit: "1400kb" }),
  );
  app.use(express.json({ limit: "16kb" }));
  app.get("/api/v1/openapi.json", (_req, res) => res.json(spec));
  app.get("/api/v1/health", (_req, res) => send(res, { status: "ok" }));
  app.get("/api/v1/ready", async (_req, res) => {
    try {
      await db.business.count({ take: 1 });
      send(res, { status: "ready" });
    } catch {
      fail(res, 503, "DATABASE_UNAVAILABLE");
    }
  });
  const auth =
    typeof security === "function"
      ? null
      : authentication(db, origin, security);
  if (auth) {
    app.use("/api/v1", (req, res, next) => {
      res.set("Cache-Control", "no-store");
      if (
        !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
        req.get("Origin") !== origin
      )
        return fail(res, 403, "ORIGIN_DENIED");
      next();
    });
    app.use("/api/v1/auth", auth.router);
  }
  app.use(
    "/api/v1/businesses",
    businesses(
      db,
      typeof security === "function" ? security : auth!.identify,
      typeof security === "function" ? undefined : security.deliver,
    ),
  );
  app.use((_req, res) => fail(res, 404, "NOT_FOUND"));
  app.use(errors);
  return app;
}
