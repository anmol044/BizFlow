import { database } from "../src/database.js";
import { it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { token } from "../src/auth.js";
it("enforces session rotation, roles, tenant isolation and one-use links", async () => {
  const url = new URL(process.env.TEST_DATABASE_URL ?? "");
  if (
    url.hostname !== "127.0.0.1" ||
    url.pathname !== "/bizflow_test" ||
    url.search
  )
    throw Error("Use isolated database");
  const db = database(url.href);
  const origin = "http://localhost:5173",
    mail = new Map<string, string>();
  const api = request(
    createApp(db, origin, {
      secret: token(),
      deliver: async (to, kind, t) => {
        mail.set(to + kind, t);
      },
    }),
  );
  const auth = "/api/v1/auth/",
    shops = "/api/v1/businesses";
  const post = (path: string, cookie = "") =>
    api.post(path).set("Origin", origin).set("Cookie", cookie);
  const cookies = (r: request.Response) =>
    r
      .get("Set-Cookie")!
      .map((c) => c.split(";")[0])
      .join("; ");
  try {
    await api.get(shops).expect(401);
    await api.post(auth + "login").expect(403);
    const account = async () => {
      const email = crypto.randomUUID() + "@example.com",
        password = token();
      const reg = await post(auth + "register")
        .send({ email, password, name: "Test" })
        .expect(201);
      expect(reg.body.data.passwordHash).toBeUndefined();
      await post(auth + "login")
        .send({ email, password: token() })
        .expect(401);
      const login = await post(auth + "login")
        .send({ email, password })
        .expect(200);
      expect(login.get("Set-Cookie")![0]).toContain("HttpOnly");
      return { id: reg.body.data.id, email, cookie: cookies(login) };
    };
    await api
      .post(shops)
      .set("Origin", origin)
      .set("Content-Type", "application/json")
      .send("{")
      .expect(400);
    await api
      .post(shops)
      .set("Origin", origin)
      .send({ name: "a".repeat(17000) })
      .expect(413);
    const a = await account(),
      b = await account();
    const rotations = await Promise.all([
      post(auth + "refresh", a.cookie),
      post(auth + "refresh", a.cookie),
    ]);
    expect(rotations.map((r) => r.status).sort()).toEqual([200, 401]);
    const rotated = cookies(rotations.find((r) => r.status === 200)!);
    await post(auth + "refresh", a.cookie).expect(401);
    const shop = await post(shops, rotated).send({ name: "Store" }).expect(201);
    const path = shops + "/" + shop.body.data.id;
    await api.get(path).set("Cookie", b.cookie).expect(404);
    await post(path + "/invitations", rotated)
      .send({ email: b.email, role: "EMPLOYEE" })
      .expect(202);
    const invite = { token: mail.get(b.email + "accept-invitation") };
    await post(auth + "accept-invitation", rotated)
      .send(invite)
      .expect(400);
    await post(auth + "accept-invitation", b.cookie)
      .send(invite)
      .expect(200);
    await post(auth + "accept-invitation", b.cookie)
      .send(invite)
      .expect(400);
    await api
      .get(path + "/members")
      .set("Cookie", b.cookie)
      .expect(403);
    const report = () => api.get(path + "/analytics").set("Cookie", b.cookie);
    await report().expect(403);
    const member = path + "/members/" + b.id;
    await api
      .patch(member)
      .set("Origin", origin)
      .set("Cookie", rotated)
      .send({ role: "MANAGER" })
      .expect(200);
    await api
      .get(path + "/members")
      .set("Cookie", b.cookie)
      .expect(200);
    await report().expect("Cache-Control", "no-store").expect(200);
    await post(path + "/invitations", rotated)
      .send({ email: b.email, role: "MANAGER" })
      .expect(202);
    const pending = mail.get(b.email + "accept-invitation");
    expect(pending).not.toBe(invite.token);
    await api
      .delete(member)
      .set("Origin", origin)
      .set("Cookie", b.cookie)
      .expect(403);
    await api
      .delete(member)
      .set("Origin", origin)
      .set("Cookie", rotated)
      .expect(200);
    await api.get(path).set("Cookie", b.cookie).expect(404);
    await report().expect(404);
    await post(auth + "accept-invitation", b.cookie)
      .send({ token: pending })
      .expect(400);
    await report().expect(404);
    await post(auth + "forgot-password")
      .send({ email: a.email })
      .expect(202);
    const reset = {
      token: mail.get(a.email + "reset-password"),
      password: token(),
    };
    await post(auth + "reset-password")
      .send(reset)
      .expect(200);
    await post(auth + "reset-password")
      .send(reset)
      .expect(400);
    await api.get(shops).set("Cookie", rotated).expect(401);
    await post(auth + "refresh", rotated).expect(401);
    await post(auth + "login")
      .send({ email: a.email, password: reset.password })
      .expect(200);
    const https = "https://store.example.com";
    const secure = request(
      createApp(db, https, { secret: token(), deliver: async () => {} }),
    );
    const login = await secure
      .post(auth + "login")
      .set("Origin", https)
      .send({ email: a.email, password: reset.password })
      .expect(200);
    const issued = login.get("Set-Cookie")!;
    expect(issued).toHaveLength(2);
    for (const cookie of issued) {
      expect(cookie).toContain("Secure");
      expect(cookie).toContain("HttpOnly");
      expect(cookie).toContain("SameSite=Strict");
    }
    await secure
      .post(auth + "logout")
      .set("Cookie", cookies(login))
      .set("Origin", origin)
      .expect(403);
    await secure
      .get(auth + "me")
      .set("Cookie", cookies(login))
      .expect("Cache-Control", "no-store")
      .expect(200);
    const securePost = (action: string, cookie: string) =>
      secure
        .post(auth + action)
        .set("Origin", https)
        .set("Cookie", cookie);
    const accessOnly = cookies(login)
      .split("; ")
      .find((c) => c.startsWith("access="))!;
    await securePost("logout", accessOnly).expect(200);
    await secure
      .get(auth + "me")
      .set("Cookie", cookies(login))
      .expect(401);
    await securePost("refresh", cookies(login)).expect(401);
    const original = cookies(
      await securePost("login", "")
        .send({ email: a.email, password: reset.password })
        .expect(200),
    );
    const newer = cookies(await securePost("refresh", original).expect(200));
    await securePost("logout", original).expect(200);
    await securePost("refresh", newer).expect(401);
    await secure
      .get(auth + "me")
      .set("Cookie", newer)
      .expect(401);
    await api
      .get(auth + "me")
      .set("Cookie", b.cookie)
      .expect(200);
    await post(auth + "logout", b.cookie).expect(200);
    await api
      .get(auth + "me")
      .set("Cookie", b.cookie)
      .expect(401);
  } finally {
    await db.$disconnect();
  }
}, 30000);
