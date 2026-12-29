import type { Response, ErrorRequestHandler } from "express";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import { pino } from "pino";
export const log = pino();
export function send(res: Response, data: unknown, status = 200) {
  res.status(status).json({ success: true, data });
}
export function fail(res: Response, status: number, code: string) {
  res.status(status).json({ success: false, error: { code } });
}
export const errors: ErrorRequestHandler = (err, _req, res, _next) => {
  void _next;
  if (err instanceof ZodError || err.type === "entity.parse.failed")
    return fail(res, 400, "INVALID_INPUT");
  if (err.status === 413) return fail(res, 413, "BODY_TOO_LARGE");
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2003") return fail(res, 409, "INVALID_REFERENCE");
    if (err.code === "P2020") return fail(res, 400, "VALUE_TOO_LARGE");
    if (err.code === "P2002") return fail(res, 409, "CONFLICT");
    if (err.code === "P2025") return fail(res, 404, "NOT_FOUND");
  }
  log.error({ name: err.name }, "Request failed");
  fail(res, 500, "INTERNAL_ERROR");
};
