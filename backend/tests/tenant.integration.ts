import {database} from "../src/database.js";

import { it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";

it("isolates two tenants and commits ownership and audit history together", async () => {
  const url = new URL(process.env.TEST_DATABASE_URL ?? "");
  if (
    url.hostname !== "127.0.0.1" ||
    url.pathname !== "/bizflow_test" ||
    url.search
  )
    throw Error("Use an isolated local bizflow_test database");
  const db = database(url.href);
  try {
    const makeUser = () =>
      db.user.create({
        data: {
          name: "Fixture",
          email: crypto.randomUUID() + "@example.invalid",
          passwordHash: "disabled",
        },
      });
    const owner = await makeUser(),
      other = await makeUser();
    const client = (id: string) =>
      request(
        createApp(db, "http://localhost:5173", (_req, res, next) => {
          res.locals.userId = id;
          next();
        }),
      );
    const path = "/api/v1/businesses";
    const result = await client(owner.id)
      .post(path)
      .send({ name: "Test Shop" })
      .expect(201);
    const businessId = result.body.data.id;
    const detail = path + "/" + businessId;
    const profile = await client(owner.id).get(detail).expect(200);
    expect(profile.body.data.role).toBe("OWNER");
    expect(profile.body.data.settings.locale).toBe("en-IN");
    await client(other.id).get(detail).expect(404);
    expect((await client(other.id).get(path).expect(200)).body.data).toEqual(
      [],
    );
    expect(
      await db.auditLog.count({
        where: { businessId, actorId: owner.id, action: "business.created" },
      }),
    ).toBe(1);
    await db.business.update({
      where: { id: businessId },
      data: { archivedAt: new Date() },
    });
    await client(owner.id).get(detail).expect(404);
  } finally {
    await db.$disconnect();
  }
});
