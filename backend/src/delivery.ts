import nodemailer from "nodemailer";
import type { Security } from "./auth.js";
export function delivery(
  url: string,
  from: string,
  origin: string,
): NonNullable<Security["deliver"]> {
  const mail = nodemailer.createTransport({ url, requireTLS: true });
  return async (to, kind, token) => {
    await mail.sendMail({
      from,
      to,
      subject: "BizFlow " + kind,
      text: origin + "/" + kind + "#token=" + token,
    });
  };
}
