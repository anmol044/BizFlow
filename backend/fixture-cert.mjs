import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
// Disposable certificate for the loopback-only test servers.
export function fixtureCert() {
  const gitSSL = "C:/Program Files/Git/usr/bin/openssl.exe";
  const pem = execFileSync(
    existsSync(gitSSL) ? gitSSL : "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-subj",
      "/CN=localhost",
      "-addext",
      "subjectAltName=IP:127.0.0.1,DNS:localhost",
      "-keyout",
      "-",
      "-out",
      "-",
    ],
    { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
  );
  return pem;
}
