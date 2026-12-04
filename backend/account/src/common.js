import { createHash, randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { transaction } from "../../db/transaction.ts";

export const zone = "Asia/Ho_Chi_Minh";
export const stamp = (time = Date.now()) => new Date(Math.floor(time / 1000) * 1000).toISOString().replace(".000Z", "+00:00");
export const today = (time = Date.now()) => new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format(time);
export const addDays = (date, days) => new Date(Date.parse(date + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
export const uid = () => randomUUID().replaceAll("-", "");
export const token = () => randomBytes(32).toString("base64url");
export const digest = (value) => createHash("sha256").update(value).digest("hex");
export const json = (value) => typeof value === "string" ? JSON.parse(value) : value;
export const date = z.iso.date();
export const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const revision = z.int().positive();
export const weekday = z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]);
export const unique = (list) => [...new Set(list)];

export class AccountError extends Error {
  constructor(status, message, fields = []) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export function parse(schema, value) {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw new AccountError(422, "Kiểm tra lại các trường đã nhập",
    result.error.issues.map(({ path, message }) => ({ field: path.join("."), message })));
}

export function cookies(req) {
  return Object.fromEntries((req.get("cookie") ?? "").split(";").flatMap((chunk) => {
    const index = chunk.indexOf("=");
    if (index <= 0) return [];
    const key = chunk.slice(0, index).trim();
    try { return [[key, decodeURIComponent(chunk.slice(index + 1))]]; }
    catch { return []; }
  }));
}

export async function ownerWrite(db, userId, action) {
  return transaction(db, async (trx) => {
    await trx("users").where({ id: userId }).forUpdate().first("id");
    return action(trx);
  });
}
