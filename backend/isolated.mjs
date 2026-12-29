import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
const dir = mkdtempSync(join(tmpdir(), "bizflow-test-"));
const password = randomBytes(32).toString("hex");
const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, {
    stdio: ["pipe", "inherit", "inherit"],
    windowsHide: true,
    ...opts,
  });
const port = String(55000 + Math.floor(Math.random() * 8000));
const pw = dir + ".pw";
writeFileSync(pw, password);
try {
  run(
    "initdb",
    [
      "-D",
      dir,
      "-U",
      "fixture",
      "-A",
      "scram-sha-256",
      "--pwfile=" + pw,
      "--locale=C",
      "-E",
      "UTF8",
    ],
    { input: password + "\n" },
  );
} finally {
  writeFileSync(pw, "");
}
run("pg_ctl", [
  "-D",
  dir,
  "-l",
  join(dir, "pg.log"),
  "-o",
  "-h 127.0.0.1 -p " + port,
  "-w",
  "start",
]);
try {
  run(
    "createdb",
    ["-h", "127.0.0.1", "-p", port, "-U", "fixture", "bizflow_test"],
    { env: { ...process.env, PGPASSWORD: password } },
  );
  process.env.TEST_DATABASE_URL = process.env.DATABASE_URL =
    "postgresql://fixture:" + password + "@127.0.0.1:" + port + "/bizflow_test";
  run(process.execPath, [
    "node_modules/prisma/build/index.js",
    "migrate",
    "deploy",
  ]);
  run(process.execPath, ["--import", "tsx", "prisma/seed.ts"], {
    env: { ...process.env, NODE_ENV: "development" },
  });
  run(process.execPath, [
    "node_modules/vitest/vitest.mjs",
    "run",
    "--config",
    "vitest.integration.ts",
  ]);
  if (process.argv.includes("--verify"))
    run(process.execPath, ["--import", "tsx", "verify.mjs"]);
} finally {
  run("pg_ctl", ["-D", dir, "-m", "fast", "-w", "stop"]);
}
