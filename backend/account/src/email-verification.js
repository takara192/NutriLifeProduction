import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import nodemailer from "nodemailer";
import { z } from "zod";
import { AccountError, parse, stamp, uid } from "./common.js";
import { transaction } from "../../db/transaction.ts";

export const gmailEmail = z.string().trim().pipe(z.email().max(254)).transform(value => value.toLowerCase())
  .refine(value => value.endsWith("@gmail.com"), "Chỉ chấp nhận địa chỉ @gmail.com.");
const challenge = z.string().regex(/^[a-f0-9]{32}$/);
const invalid = () => new AccountError(400, "Mã xác thực không đúng, đã hết hạn hoặc đã được sử dụng. Hãy yêu cầu mã mới.");
const responseMessage = "Nếu địa chỉ đủ điều kiện, mã xác thực đã được gửi. Kiểm tra Gmail và mục thư rác; mã có hiệu lực 10 phút.";
const compare = (left, right) => typeof left === "string" && left.length === right.length && timingSafeEqual(Buffer.from(left), Buffer.from(right));

export function createEmailVerification(db, env, secret, sendOverride) {
  const hash = (id, code) => createHmac("sha256", secret).update(id + ":" + code).digest("hex");
  const configured = () => typeof sendOverride === "function" || ["SMTP_HOST", "SMTP_FROM", "SMTP_USER", "SMTP_PASSWORD"].every(key => env[key]?.trim());
  function requireConfigured() { if (!configured()) throw new AccountError(503, "Chưa cấu hình gửi mã Gmail. Vui lòng dùng đăng nhập Google hoặc liên hệ quản trị viên."); }
  function rate(previous) {
    const now = Date.now();
    if (!previous?.used_at && previous?.delivery_state !== "failed" && previous?.last_sent && now - Date.parse(previous.last_sent) < 60000) throw new AccountError(429, "Vui lòng chờ 60 giây trước khi yêu cầu mã mới.");
    const currentWindow = previous && now - Date.parse(previous.window_start) < 3600000;
    if (currentWindow && previous.send_count >= 5) throw new AccountError(429, "Đã đạt giới hạn 5 lần gửi mã mỗi giờ. Vui lòng thử lại sau.");
    return { window_start: currentWindow ? previous.window_start : stamp(), send_count: currentWindow ? previous.send_count + 1 : 1 };
  }
  async function stage(trx, user, passwordHash, previous, challengeId = uid()) {
    let code;
    do { code = String(randomInt(0, 1000000)).padStart(6, "0"); } while (hash(challengeId, code) === previous?.code_hash);
    const values = { user_id: user.id, challenge_id: challengeId, code_hash: hash(challengeId, code), pending_password: passwordHash,
      expires: stamp(Date.now() + 600000), attempts: 0, last_sent: stamp(), ...rate(previous), delivery_state: "pending", used_at: null };
    await trx("emailverifications").insert(values).onConflict("user_id").merge();
    return { id: user.id, challenge_id: challengeId, to: user.email, code };
  }
  async function prepare(trx, input, passwordHash, { strictNew = false, role = "member", is_active = true, name } = {}) {
    requireConfigured();
    const email = parse(gmailEmail, input.email);
    if (strictNew && await trx("users").where({ email }).forUpdate().first("id")) throw new AccountError(409, "Email đã có tài khoản.");
    const id = uid();
    await trx("users").insert({ id, email, password: passwordHash, created: stamp(), role, is_active, email_verification_required: 1 })
      .onConflict("email").merge(["email"]);
    const user = await trx("users").where({ email }).forUpdate().first();
    if (!user.email_verification_required || user.email_verified_at || !user.is_active && !strictNew) return { id: user.id, challenge_id: uid() };
    if (name) await trx("profiles").insert({ user_id: user.id, name, dietary_preferences: "[]", allergies: "[]" }).onConflict("user_id").merge(["name"]);
    const previous = await trx("emailverifications").where({ user_id: user.id }).forUpdate().first();
    return stage(trx, user, passwordHash, previous);
  }
  async function send(prepared) {
    if (!prepared.code) return;
    try {
      if (sendOverride) await sendOverride({ to: prepared.to, code: prepared.code, challenge_id: prepared.challenge_id });
      else {
        const port = Number(env.SMTP_PORT || 587);
        const transport = nodemailer.createTransport({ host: env.SMTP_HOST, port, secure: port === 465, requireTLS: port !== 465,
          auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 10000 });
        await transport.sendMail({ from: env.SMTP_FROM, to: prepared.to, subject: "NutriMate · Mã xác thực Gmail",
          text: `Mã xác thực NutriMate của bạn: ${prepared.code}\n\nMã có hiệu lực 10 phút, chỉ dùng một lần. Không chia sẻ mã với người khác. Nếu không yêu cầu đăng ký, hãy bỏ qua thư này.` });
      }
      await db("emailverifications").where({ user_id: prepared.id, challenge_id: prepared.challenge_id, code_hash: hash(prepared.challenge_id, prepared.code) }).update({ delivery_state: "sent" });
    } catch {
      await db("emailverifications").where({ user_id: prepared.id, challenge_id: prepared.challenge_id, code_hash: hash(prepared.challenge_id, prepared.code) }).update({ delivery_state: "failed" });
      throw new AccountError(503, "Không gửi được mã xác thực. Tài khoản chưa được kích hoạt; hãy kiểm tra địa chỉ hoặc thử gửi lại sau.");
    }
  }
  function reply(prepared) { return { message: responseMessage, verification_required: true, challenge_id: prepared.challenge_id, expires_in: 600 }; }
  async function register(input, passwordHash) {
    const prepared = await transaction(db, trx => prepare(trx, input, passwordHash)); await send(prepared); return reply(prepared);
  }
  async function resend(body) {
    requireConfigured(); const input = parse(z.strictObject({ email: gmailEmail, challenge_id: challenge }), body);
    const prepared = await transaction(db, async trx => {
      const user = await trx("users").where({ email: input.email }).forUpdate().first();
      const record = user && await trx("emailverifications").where({ user_id: user.id, challenge_id: input.challenge_id }).forUpdate().first();
      if (!user?.is_active || !user.email_verification_required || !record || record.used_at) return { challenge_id: input.challenge_id };
      return stage(trx, user, record.pending_password, record, record.challenge_id);
    }); await send(prepared); return reply(prepared);
  }
  async function verify(body) {
    const input = parse(z.strictObject({ email: gmailEmail, challenge_id: challenge, code: z.string().regex(/^\d{6}$/, "Nhập mã gồm 6 chữ số.") }), body);
    const valid = await transaction(db, async trx => {
      const user = await trx("users").where({ email: input.email }).forUpdate().first();
      const record = user && await trx("emailverifications").where({ user_id: user.id, challenge_id: input.challenge_id }).forUpdate().first();
      if (!user || !user.email_verification_required || !record || record.used_at || record.delivery_state !== "sent"
        || record.expires <= stamp() || record.attempts >= 5) return false;
      if (!compare(record.code_hash, hash(input.challenge_id, input.code))) {
        await trx("emailverifications").where({ user_id: user.id }).increment("attempts", 1); return false;
      }
      await trx("users").where({ id: user.id }).update({ email_verified_at: stamp(), email_verification_required: 0, password: record.pending_password, revision: trx.raw("revision + 1") });
      await trx("sessions").where({ user_id: user.id }).whereNull("revoked").update({ revoked: stamp() });
      await trx("emailverifications").where({ user_id: user.id }).update({ used_at: stamp(), code_hash: null, pending_password: null });
      return true;
    }); if (!valid) throw invalid();
  }
  return { configured, prepare, send, reply, register, resend, verify };
}
