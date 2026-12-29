import "dotenv/config";
import { withWeb } from "./web.js";
const hosted = process.env.BIZFLOW_WEB === "1";
import { database } from "./database.js";
import { z } from "zod";
import { createApp } from "./app.js";
import { delivery } from "./delivery.js";
import { log } from "./http.js";
const config = z
  .object({
    DATABASE_URL: z
      .url({ protocol: /^postgres(ql)?$/ })
      .refine((value) => !value.includes("REPLACE_ME")),
    APP_ORIGIN: z
      .url({ protocol: /^https?$/ })
      .refine((value) => new URL(value).origin === value),
    JWT_SECRET: z
      .string()
      .min(32)
      .refine((v) => !v.includes("REPLACE_ME")),
    SMTP_URL: z.url({ protocol: /^smtps?$/ }).optional(),
    MAIL_FROM: z.email().optional(),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  })
  .parse({
    ...process.env,
    APP_ORIGIN:
      process.env.APP_ORIGIN ??
      (hosted ? process.env.RENDER_EXTERNAL_URL : undefined),
  });
const db = database(process.env.DATABASE_URL);
if (
  process.env.NODE_ENV === "production" &&
  !config.APP_ORIGIN.startsWith("https:")
)
  throw Error("HTTPS required");
const app = createApp(db, config.APP_ORIGIN, {
  secret: config.JWT_SECRET,
  deliver:
    config.SMTP_URL && config.MAIL_FROM
      ? delivery(config.SMTP_URL, config.MAIL_FROM, config.APP_ORIGIN)
      : undefined,
});
if (hosted && process.env.RENDER === "true") app.set("trust proxy", 1);
const site = hosted ? withWeb(app, "public") : app;
const server = site.listen(config.PORT, hosted ? "0.0.0.0" : "127.0.0.1", () =>
  log.info({ port: config.PORT }, "API listening"),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => server.close(() => void db.$disconnect()));
