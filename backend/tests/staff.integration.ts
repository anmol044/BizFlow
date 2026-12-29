import { database } from "../src/database.js";
import { it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { token } from "../src/auth.js";
it("isolates owner-managed staff and revokes access on lifecycle changes", async () => {
  const url = new URL(process.env.TEST_DATABASE_URL ?? "");
  if (
    url.hostname !== "127.0.0.1" ||
    url.pathname !== "/bizflow_test" ||
    url.search
  )
    throw Error("Use isolated database");
  const db = database(url.href);
  const origin = "http://localhost:5173",
    secret = token();
  const api = request(
    createApp(db, origin, {
      secret,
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
    const password = token(),
      email = token() + "@example.com";
    const owner = (
      await post(auth + "register")
        .send({ name: "Owner", email, password })
        .expect(201)
    ).body.data;
    const cookie = cookies(
      await post(auth + "login")
        .send({ email, password })
        .expect(200),
    );
    const shop = async () =>
      shops +
      "/" +
      (await post(shops, cookie).send({ name: "Shop" }).expect(201)).body.data
        .id;
    const first = await shop(),
      second = await shop();
    const path = first + "/staff",
      username = "shop_" + token().slice(0, 12);
    const data = { name: "Staff", username, password, role: "MANAGER" };
    const patch = (url: string, body: object, who = cookie) =>
      api.patch(url).set("Origin", origin).set("Cookie", who).send(body);
    await post(path, cookie)
      .send({ ...data, role: "OWNER" })
      .expect(400);
    await post(path, cookie)
      .send({ ...data, password: "short" })
      .expect(400);
    const staff = (await post(path, cookie).send(data).expect(201)).body.data;
    expect(staff.passwordHash).toBeUndefined();
    await post(path, cookie)
      .send({ ...data, username: username.toUpperCase() })
      .expect(409);
    const target = path + "/" + staff.id;
    await patch(second + "/staff/" + staff.id, { password }).expect(404);
    await patch(path + "/" + owner.id, { disabled: true }).expect(404);
    const login = (p: string) =>
      post(auth + "login").send({
        username: username.toUpperCase(),
        password: p,
      });
    const session = cookies(await login(password).expect(200));
    await api.get(second).set("Cookie", session).expect(404);
    await post(shops, session).send({ name: "Extra" }).expect(403);
    await post(auth + "accept-invitation", session)
      .send({ token: token() })
      .expect(403);
    await post(path, session).send(data).expect(403);
    await patch(target, { disabled: true }, session).expect(403);
    await patch(target, { disabled: true }).expect(200);
    await login(password).expect(401);
    await patch(target, { disabled: false }).expect(200);
    await api.get(first).set("Cookie", session).expect(401);
    await post(auth + "refresh", session).expect(401);
    const fresh = cookies(await login(password).expect(200)),
      replacement = token();
    await patch(target, { password: replacement }).expect(200);
    await api.get(first).set("Cookie", fresh).expect(401);
    await login(password).expect(401);
    const last = cookies(await login(replacement).expect(200));
    await api
      .delete(first + "/members/" + staff.id)
      .set("Origin", origin)
      .set("Cookie", cookie)
      .expect(200);
    await api
      .get(auth + "me")
      .set("Cookie", last)
      .expect(401);
    await login(replacement).expect(401);
    expect(
      await db.auditLog.count({
        where: {
          targetId: staff.id,
          actorId: owner.id,
          action: { startsWith: "staff." },
        },
      }),
    ).toBe(4);
  } finally {
    await db.$disconnect();
  }
}, 20000);
