import { PrismaClient } from "@prisma/client";
import { it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { token } from "../src/auth.js";

it("supports username login, owner/manager staff management, revocation and isolation", async () => {
  const url = new URL(process.env.TEST_DATABASE_URL ?? "");
  if (
    url.hostname !== "127.0.0.1" ||
    url.pathname !== "/bizflow_test" ||
    url.search
  )
    throw Error("Use isolated database");
  const db = new PrismaClient({ datasourceUrl: url.href });
  const origin = "http://localhost:5173";
  const sent: string[] = [];
  const api = request(
    createApp(db, origin, {
      secret: token(),
      deliver: async (to, kind) => {
        sent.push(`${to}:${kind}`);
      },
    }),
  );
  const auth = "/api/v1/auth/";
  const shops = "/api/v1/businesses";
  const post = (path: string, cookie = "") =>
    api.post(path).set("Origin", origin).set("Cookie", cookie);
  const patch = (path: string, cookie = "") =>
    api.patch(path).set("Origin", origin).set("Cookie", cookie);
  const cookies = (r: request.Response) =>
    r
      .get("Set-Cookie")!
      .map((c) => c.split(";")[0])
      .join("; ");

  try {
    const createOwner = async (name: string) => {
      const email = crypto.randomUUID() + "@example.com";
      const password = token();
      const reg = await post(auth + "register")
        .send({ name, email, password })
        .expect(201);
      // Brand-new owner with zero businesses can still log in.
      const login = await post(auth + "login")
        .send({ identifier: email, password })
        .expect(200);
      const cookie = cookies(login);
      const me = await api
        .get(auth + "me")
        .set("Cookie", cookie)
        .expect(200);
      expect(me.body.data).toEqual({
        id: reg.body.data.id,
        name,
        email,
        loginId: null,
        businesses: [],
      });
      const shop = await post(shops, cookie)
        .send({ name: name + " Store" })
        .expect(201);
      return { id: reg.body.data.id, email, cookie, shopId: shop.body.data.id };
    };

    const ownerA = await createOwner("Owner A");
    const ownerB = await createOwner("Owner B");
    const shopA = `${shops}/${ownerA.shopId}`;
    const shopB = `${shops}/${ownerB.shopId}`;

    // Owner creates Manager in Shop A.
    const managerUsername = "mgr_" + crypto.randomUUID().slice(0, 8);
    const managerPassword = token();
    const mgrRes = await post(`${shopA}/staff`, ownerA.cookie)
      .send({
        name: "Manager One",
        username: managerUsername,
        password: managerPassword,
        role: "MANAGER",
      })
      .expect(201);
    expect(mgrRes.body.data).toMatchObject({
      name: "Manager One",
      email: null,
      loginId: managerUsername,
      role: "MANAGER",
      isActive: true,
    });
    expect(mgrRes.body.data.passwordHash).toBeUndefined();
    const managerId = mgrRes.body.data.id;

    // Duplicate username returns 409.
    await post(`${shopA}/staff`, ownerA.cookie)
      .send({
        name: "Dup",
        username: managerUsername,
        password: token(),
      })
      .expect(409);

    // Nobody can create OWNER.
    await post(`${shopA}/staff`, ownerA.cookie)
      .send({
        name: "Extra Owner",
        username: "ow_" + crypto.randomUUID().slice(0, 8),
        password: token(),
        role: "OWNER",
      })
      .expect(403);

    // Audit & createdById persisted.
    const mgrMember = await db.businessMember.findUnique({
      where: {
        businessId_userId: { businessId: ownerA.shopId, userId: managerId },
      },
    });
    expect(mgrMember?.createdById).toBe(ownerA.id);
    expect(
      await db.auditLog.count({
        where: {
          businessId: ownerA.shopId,
          actorId: ownerA.id,
          targetId: managerId,
          action: "staff.created",
        },
      }),
    ).toBe(1);

    // Manager logs in with case-insensitive username identifier.
    const mgrLogin = await post(auth + "login")
      .send({
        identifier: managerUsername.toUpperCase(),
        password: managerPassword,
      })
      .expect(200);
    const mgrCookie = cookies(mgrLogin);
    const mgrMe = await api
      .get(auth + "me")
      .set("Cookie", mgrCookie)
      .expect(200);
    expect(mgrMe.body.data).toEqual({
      id: managerId,
      name: "Manager One",
      email: null,
      loginId: managerUsername,
      businesses: [
        { id: ownerA.shopId, name: "Owner A Store", role: "MANAGER" },
      ],
    });

    // Manager blocked from creating MANAGER or OWNER.
    await post(`${shopA}/staff`, mgrCookie)
      .send({
        name: "Bad Mgr",
        username: "bm_" + crypto.randomUUID().slice(0, 8),
        password: token(),
        role: "MANAGER",
      })
      .expect(403);
    await post(`${shopA}/staff`, mgrCookie)
      .send({
        name: "Bad Own",
        username: "bo_" + crypto.randomUUID().slice(0, 8),
        password: token(),
        role: "OWNER",
      })
      .expect(403);

    // Manager blocked from targeting Owner or self (Manager).
    await patch(`${shopA}/staff/${ownerA.id}`, mgrCookie)
      .send({ isActive: false })
      .expect(403);
    await patch(`${shopA}/staff/${managerId}`, mgrCookie)
      .send({ isActive: false })
      .expect(403);

    // Cross-shop isolation: Manager A cannot access or create staff in Shop B.
    await post(`${shopB}/staff`, mgrCookie)
      .send({
        name: "Intruder",
        username: "in_" + crypto.randomUUID().slice(0, 8),
        password: token(),
      })
      .expect(404);
    await patch(`${shopB}/staff/${ownerB.id}`, mgrCookie)
      .send({ isActive: false })
      .expect(404);

    // Manager creates Staff (defaults to EMPLOYEE).
    const staffUsername = "st_" + crypto.randomUUID().slice(0, 8);
    const staffPassword = token();
    const staffRes = await post(`${shopA}/staff`, mgrCookie)
      .send({
        name: "Staff One",
        username: staffUsername,
        password: staffPassword,
      })
      .expect(201);
    expect(staffRes.body.data.role).toBe("EMPLOYEE");
    expect(staffRes.body.data.email).toBeNull();
    const staffId = staffRes.body.data.id;

    // Staff logs in via username and checks /auth/me.
    const staffLogin = await post(auth + "login")
      .send({ identifier: staffUsername, password: staffPassword })
      .expect(200);
    const staffCookie = cookies(staffLogin);
    const staffMe = await api
      .get(auth + "me")
      .set("Cookie", staffCookie)
      .expect(200);
    expect(staffMe.body.data.businesses).toEqual([
      { id: ownerA.shopId, name: "Owner A Store", role: "EMPLOYEE" },
    ]);

    // Staff blocked from /staff and /members routes.
    await post(`${shopA}/staff`, staffCookie)
      .send({
        name: "No",
        username: "no_" + crypto.randomUUID().slice(0, 8),
        password: token(),
      })
      .expect(403);
    await patch(`${shopA}/staff/${staffId}`, staffCookie)
      .send({ isActive: false })
      .expect(403);
    await api
      .get(`${shopA}/members`)
      .set("Cookie", staffCookie)
      .expect(403);

    // Nullable email safety in forgot-password & accept-invitation.
    await post(auth + "forgot-password")
      .send({ email: "nonexistent@example.com" })
      .expect(202);
    expect(sent).toEqual([]);
    await post(auth + "accept-invitation", staffCookie)
      .send({ token: token() })
      .expect(400);

    // Manager deactivates Staff -> session revoked immediately & login rejected.
    await patch(`${shopA}/staff/${staffId}`, mgrCookie)
      .send({ isActive: false })
      .expect(200);
    await api
      .get(auth + "me")
      .set("Cookie", staffCookie)
      .expect(401);
    await post(auth + "refresh", staffCookie).expect(401);
    await post(auth + "login")
      .send({ identifier: staffUsername, password: staffPassword })
      .expect(403);
    expect(
      await db.auditLog.count({
        where: {
          businessId: ownerA.shopId,
          actorId: managerId,
          targetId: staffId,
          action: "staff.updated",
        },
      }),
    ).toBe(1);

    // Owner reactivates Staff and resets password.
    const nextPassword = token();
    await patch(`${shopA}/staff/${staffId}`, ownerA.cookie)
      .send({ isActive: true, password: nextPassword })
      .expect(200);
    await post(auth + "login")
      .send({ identifier: staffUsername, password: staffPassword })
      .expect(401);
    await post(auth + "login")
      .send({ identifier: staffUsername, password: nextPassword })
      .expect(200);
    expect(
      await db.auditLog.count({
        where: {
          businessId: ownerA.shopId,
          actorId: ownerA.id,
          targetId: staffId,
          action: "staff.password_reset",
        },
      }),
    ).toBe(1);

    // Owner cannot target self; Owner can deactivate Manager (revoking session).
    await patch(`${shopA}/staff/${ownerA.id}`, ownerA.cookie)
      .send({ isActive: false })
      .expect(403);
    await patch(`${shopA}/staff/${managerId}`, ownerA.cookie)
      .send({ isActive: false })
      .expect(200);
    await api
      .get(auth + "me")
      .set("Cookie", mgrCookie)
      .expect(401);
    await api.get(shopA).set("Cookie", mgrCookie).expect(401);

    // Cross-shop isolation for Owner B trying to patch Staff A.
    await patch(`${shopB}/staff/${staffId}`, ownerB.cookie)
      .send({ isActive: false })
      .expect(404);
  } finally {
    await db.$disconnect();
  }
}, 45000);
