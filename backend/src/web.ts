import express from "express";
import { resolve } from "node:path";
import helmet from "helmet";
import type { Express } from "express";

export function withWeb(api: Express, directory: string) {
  const site = express();
  const root = resolve(directory);
  site.use(helmet());

  site.use((req, res, next) => {
    if (/^\/api(?:\/|$)/i.test(req.path)) return api(req, res, next);
    next();
  });
  site.use(express.static(root, { index: false }));
  site.get(
    [
      "/",
      "/login",
      "/register",
      "/home",
      "/billing",
      "/invoices",
      "/team",
      "/cash-close",
      "/books",
      "/sales",
      "/inventory",
      "/customers",
      "/suppliers",
      "/purchases",
      "/expenses",
      "/analytics",
      "/insights",
      "/settings",
      "/logout",
      "/reset-password",
      "/accept-invitation",
    ],
    (_req, res) => {
      res.set("Cache-Control", "no-cache").sendFile("index.html", { root });
    },
  );
  return site;
}
