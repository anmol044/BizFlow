// Standalone loopback TLS and mail checks. Never load deployment credentials.
import { fixtureCert } from "./fixture-cert.mjs";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { createServer as tlsServer } from "node:tls";
import { createServer as httpsServer, get } from "node:https";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { delivery } from "./src/delivery.ts";
import { createApp } from "./src/app.ts";
import { token } from "./src/auth.ts";
const host = "127.0.0.1";
if (!process.argv.includes("--fixture")) {
  const pem = fixtureCert();
  const cert = pem.match(
    /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/,
  )[0];
  const file = join(mkdtempSync(join(tmpdir(), "bizflow-tls-")), "ca.crt");
  writeFileSync(file, cert);
  execFileSync(
    process.execPath,
    ["--import", "tsx", fileURLToPath(import.meta.url), "--fixture"],
    {
      input: pem,
      env: { ...process.env, NODE_EXTRA_CA_CERTS: file },
      windowsHide: true,
      stdio: ["pipe", "inherit", "inherit"],
    },
  );
} else {
  let pem = "";
  for await (const chunk of process.stdin) pem += chunk;
  const options = { key: pem, cert: pem, minVersion: "TLSv1.2" };
  const app = createApp({}, "https://localhost", { secret: token() });
  const web = httpsServer(options, app);
  let message = "";
  const smtp = tlsServer(options, (socket) => {
    socket.setTimeout(10000, () => socket.destroy());
    socket.write("220 localhost test\r\n");
    let buffer = "",
      reading = false;
    socket.on("data", (chunk) => {
      buffer += chunk.toString();
      while (buffer.includes("\r\n")) {
        const end = buffer.indexOf("\r\n");
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (reading && line !== ".") {
          message += line + "\n";
          continue;
        }
        if (line === "DATA") {
          reading = true;
          socket.write("354 continue\r\n");
          continue;
        }
        if (line === "QUIT") {
          socket.end("221 bye\r\n");
          return;
        }
        if (line === ".") reading = false;
        socket.write("250 OK\r\n");
      }
    });
  });
  try {
    for (const server of [web, smtp]) {
      server.listen(0, host);
      await once(server, "listening");
    }
    const url = "https://" + host + ":" + web.address().port;
    await new Promise((resolve, reject) =>
      get(url + "/api/v1/health", (res) => {
        assert.equal(res.statusCode, 200);
        assert.ok(res.socket.authorized);
        assert.ok(res.headers["strict-transport-security"]);
        res.resume();
        res.on("end", resolve);
      }).on("error", reject),
    );
    const send = delivery(
      "smtps://" + host + ":" + smtp.address().port,
      "sender@example.com",
      url,
    );
    for (const kind of ["reset-password", "accept-invitation"]) {
      message = "";
      const value = token();
      await send("fixture@example.com", kind, value);
      assert.ok(
        message
          .replaceAll("=\n", "")
          .replaceAll("=3D", "=")
          .includes(url + "/" + kind + "#token=" + value),
      );
    }
    console.log(
      "Verified TLS health response, HSTS, and both loopback SMTPS messages",
    );
  } finally {
    smtp.close();
    web.close();
  }
}
