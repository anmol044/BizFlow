import { Router } from "express";
import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { collect, dec } from "./ledger.js";
import { ist } from "./metrics.js";
import { send, fail } from "./http.js";

const day = z.iso
  .date()
  .refine((v) => v >= "1900-01-01" && v <= ist(new Date()));
const amount = z.string().regex(/^\d{1,14}(?:\.\d{1,2})?$/);
const net = z.string().regex(/^-?\d{1,14}(?:\.\d{1,2})?$/);
const base = {
  date: day,
  version: z.number().int().nonnegative(),
  digest: z.string().length(64),
  note: z.string().trim().max(400),
};
const command = z.discriminatedUnion("action", [
  z.strictObject({ ...base, action: z.literal("OPEN"), cash: amount }),
  z.strictObject({ ...base, action: z.literal("HANDOVER"), cash: amount }),
  z.strictObject({
    ...base,
    action: z.literal("CLOSE"),
    cash: amount,
    upi: net,
    card: net,
  }),
  z.strictObject({ ...base, action: z.literal("REOPEN") }),
]);
async function read(
  tx: Prisma.TransactionClient,
  businessId: string,
  date: string,
) {
  const history = await tx.drawerAction.findMany({
    where: { businessId, date: new Date(date) },
    orderBy: { version: "desc" },
    include: { actor: { select: { name: true } } },
  });
  const last = history[0],
    opening = (
      history.find((h) => h.action === "OPEN")?.snapshot as
        { cash: string } | undefined
    )?.cash;
  const methods = new Map<string, string>();
  const { events, warnings } = await collect(tx, businessId, date, { methods });
  let cash = dec(),
    upi = dec(),
    card = dec(),
    bank = dec();
  const movements: string[][] = [];
  for (const e of events) {
    if (e.date !== date || e.kind === "OPENING" || e.reversedKind === "OPENING")
      continue;
    const method = methods.get(e.id);
    for (const l of e.lines) {
      if (l.account !== "CASH" && l.account !== "BANK") continue;
      const v = dec(l.value);
      let channel = "Cash";
      if (l.account === "CASH") cash = cash.plus(v);
      else if (method === "UPI") {
        upi = upi.plus(v);
        channel = "UPI";
      } else if (method === "CARD") {
        card = card.plus(v);
        channel = "Card";
      } else if (method?.startsWith("SPLIT:")) {
        const u = dec(method.slice(6)).negated();
        upi = upi.plus(u);
        card = card.plus(v.minus(u));
        if (!u.isZero())
          movements.push([e.id, e.kind, e.memo, "UPI", u.toFixed(2)]);
        if (!v.eq(u))
          movements.push([e.id, e.kind, e.memo, "Card", v.minus(u).toFixed(2)]);
        continue;
      } else {
        bank = bank.plus(v);
        channel = "Other bank";
      }
      movements.push([e.id, e.kind, e.memo, channel, l.value]);
    }
  }
  const expected = {
    cash: cash.plus(opening ?? 0).toFixed(2),
    upi: upi.toFixed(2),
    card: card.toFixed(2),
  };
  const live = {
    expected,
    opening: opening ?? null,
    netCash: cash.toFixed(2),
    bank: bank.toFixed(2),
    movements,
    warnings: warnings.sort(),
  };
  const digest = createHash("sha256")
    .update(JSON.stringify(live))
    .digest("hex");
  return {
    live,
    digest,
    version: last?.version ?? 0,
    closed: last?.action === "CLOSE",
    changed: last?.action === "CLOSE" && last.digest !== digest,
    history: history.map((h) => ({
      action: h.action,
      actor: h.actor.name,
      createdAt: h.createdAt,
      note: h.note,
      snapshot: h.snapshot,
      version: h.version,
    })),
  };
}
export function galla(db: PrismaClient) {
  const r = Router();
  r.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  r.get("/", async (req, res) => {
    const { businessId, role } = res.locals.member,
      date = day.parse(req.query.date);
    if (role === "EMPLOYEE" && date !== ist(new Date()))
      return fail(res, 403, "TODAY_ONLY");
    const state = await db.$transaction((tx) => read(tx, businessId, date), {
      isolationLevel: "RepeatableRead",
      timeout: 30000,
    });
    const { digest, version, closed } = state;
    send(
      res,
      role === "EMPLOYEE"
        ? { role, digest, version, closed }
        : { role, ...state },
    );
  });
  r.post("/", async (req, res) => {
    const { businessId, role } = res.locals.member,
      actorId = res.locals.userId;
    const p = command.parse(req.body);
    if (
      (role === "EMPLOYEE" &&
        (p.action !== "HANDOVER" || p.date !== ist(new Date()))) ||
      (p.action === "REOPEN" && role !== "OWNER")
    )
      return fail(res, 403, "FORBIDDEN");
    try {
      const error = await db.$transaction(
        async (tx) => {
          const s = await read(tx, businessId, p.date);
          if (
            p.version !== s.version ||
            p.digest !== s.digest ||
            s.closed !== (p.action === "REOPEN")
          )
            return "REFRESH_AND_REVIEW";
          if (!s.version && p.action !== "OPEN") return "OPEN_DRAWER_FIRST";
          const cash = p.action === "REOPEN" ? null : dec(p.cash).toFixed(2);
          const diff =
            p.action === "HANDOVER" || p.action === "CLOSE"
              ? dec(p.cash).minus(s.live.expected.cash).toFixed(2)
              : null;
          const digital =
            p.action === "CLOSE"
              ? {
                  upi: dec(p.upi).toFixed(2),
                  card: dec(p.card).toFixed(2),
                  upiDiff: dec(p.upi).minus(s.live.expected.upi).toFixed(2),
                  cardDiff: dec(p.card).minus(s.live.expected.card).toFixed(2),
                }
              : null;
          if (
            !p.note &&
            (p.action === "REOPEN" ||
              p.action === "HANDOVER" ||
              (p.action === "OPEN" && s.version > 0) ||
              (diff && diff !== "0.00") ||
              (digital &&
                (digital.upiDiff !== "0.00" || digital.cardDiff !== "0.00")))
          )
            return "EXPLANATION_REQUIRED";
          const record = await tx.drawerAction.create({
            data: {
              businessId,
              actorId,
              date: new Date(p.date),
              version: p.version + 1,
              digest: p.digest,
              action: p.action,
              note: p.note,
              snapshot: {
                cash,
                diff,
                digital,
                expected: s.live.expected,
                ...(p.action === "CLOSE" ? { report: s.live } : {}),
              },
            },
          });
          await tx.auditLog.create({
            data: {
              businessId,
              actorId,
              action: "drawer." + p.action.toLowerCase(),
              targetId: record.id,
            },
          });
          return null;
        },
        { isolationLevel: "Serializable", timeout: 30000 },
      );
      if (error)
        return fail(res, error === "EXPLANATION_REQUIRED" ? 400 : 409, error);
      send(res, null);
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        ["P2034", "P2002"].includes(e.code)
      )
        return fail(res, 409, "REFRESH_AND_REVIEW");
      throw e;
    }
  });
  return r;
}
