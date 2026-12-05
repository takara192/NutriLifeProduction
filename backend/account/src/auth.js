import { createEmailVerification, gmailEmail } from "./email-verification.js";
import { createHash } from "node:crypto";
import argon2 from "argon2";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import nodemailer from "nodemailer";
import { z } from "zod";
import { AccountError, cookies, digest, ownerWrite, parse, stamp, token, uid, zone } from "./common.js";

const sessionCookie = "nutrimate_session";
const refreshCookie = "nutrimate_refresh";
const lifetime = 7 * 86400;
const audience = "nutrimate-session";
const issuer = "nutrimate";
const password = z.string().min(10).max(128);
const email = z.string().trim().pipe(z.email().max(254)).transform((value) => value.toLowerCase());
const credentials = z.object({
  email, password, client: z.enum(["web", "mobile"]).default("web"),
  device: z.string().min(1).max(100).default("Web"),
});
const pushToken = z.strictObject({ token: z.string().max(512).regex(/^(?:(?:Expo|Exponent)PushToken\[[^\s\[\]]+\]|FCM:[A-Za-z0-9_:-]{20,500})$/) });
const resetMessage = "Nếu email tồn tại, hướng dẫn đặt lại mật khẩu đã được gửi.";
const invalidReset = () => new AccountError(400, "Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn");
const noSession = () => new AccountError(401, "Vui lòng đăng nhập lại");
export const isFcm = (value) => value.startsWith("FCM:");
export const fcmEnabled = (env) => ["fcm", "both"].includes(env.PUSH_PROVIDER) && /^[a-z][a-z0-9-]{4,29}$/.test(env.FCM_PROJECT_ID ?? "");

export function hashPassword(value) {
  return argon2.hash(value, { timeCost: 3, memoryCost: 65536, parallelism: 1 });
}

async function verifyPassword(encoded, value) {
  try {
    if (encoded.startsWith("$argon2")) return await argon2.verify(encoded, value);
    const prefix = "bcrypt-sha384:";
    if (encoded.startsWith(prefix)) {
      value = createHash("sha384").update(value).digest("base64");
      encoded = encoded.slice(prefix.length);
    } else if (Buffer.byteLength(value) > 72) {
      await bcrypt.compare("invalid-password", encoded);
      return false;
    }
    return await bcrypt.compare(value, encoded);
  } catch {
    return false;
  }
}

export function accountAuth(db, env, { sendVerification } = {}) {
  const key = env.JWT_SECRET || (env.NODE_ENV !== "production" && token());
  if (typeof key !== "string" || Buffer.byteLength(key) < 32) throw new Error("JWT_SECRET needs at least 32 bytes.");
  const verification = createEmailVerification(db, env, key, sendVerification);
  const cookieOptions = { httpOnly: true, secure: env.NODE_ENV === "production" || env.COOKIE_SECURE === "1", sameSite: "lax" };
  const now = () => stamp();
  let dummy;

  function clear(res) {
    res.clearCookie(sessionCookie, { ...cookieOptions, path: "/" });
    res.clearCookie(refreshCookie, { ...cookieOptions, path: "/api/auth" });
  }

  async function identify(req, connection = db) {
    const jar = cookies(req);
    const bearer = req.get("authorization")?.match(/^Bearer ([^\s]+)$/i);
    if (req.get("authorization") && !bearer) return undefined;
    const value = bearer?.[1] ?? jar[sessionCookie];
    if (!value) return undefined;
    const query = connection("sessions").where({ digest: digest(value) }).whereNull("revoked").where("expires", ">", now());
    if (!/^[A-Za-z0-9_-]{43}$/.test(value)) {
      let claims;
      try { claims = jwt.verify(value, key, { algorithms: ["HS256"], issuer, audience }); }
      catch { return undefined; }
      if (typeof claims.sid !== "string" || typeof claims.sub !== "string"
        || !Number.isInteger(claims.iat) || !Number.isInteger(claims.exp)) return undefined;
      query.where({ id: claims.sid, user_id: claims.sub });
    }
    const session = await query.first();
    if (!session) return undefined;
    const user = await connection("users").where({ id: session.user_id, is_active: 1, email_verification_required: 0 }).first("id");
    return user ? session : undefined;
  }

  async function required(req, _res, next) {
    const bearer = /^Bearer /i.test(req.get("authorization") ?? "");
    if (!bearer && cookies(req)[sessionCookie] && !["GET", "HEAD", "OPTIONS"].includes(req.method)
      && (req.get("x-nutrimate-client") !== "web" || req.get("sec-fetch-site") === "cross-site")) {
      throw new AccountError(403, "Thiếu xác nhận yêu cầu từ web");
    }
    const session = await identify(req);
    if (!session) throw noSession();
    await touchSession(session);
    req.session = session;
    next();
  }

  async function touchSession(session) {
    const threshold = stamp(Date.now() - 60000);
    if (!session.last_seen || session.last_seen < threshold) {
      await db("sessions").where({ id: session.id }).whereNull("revoked")
        .where((q) => q.whereNull("last_seen").orWhere("last_seen", "<", threshold)).update({ last_seen: now() });
    }
  }

  async function createSession(connection, user, client, device) {
    const current = await connection("users").where({ id: user.id, is_active: 1 }).first("id", "role", "email_verification_required");
    if (current?.email_verification_required) throw new AccountError(403, "Gmail chưa được xác thực. Hãy nhập mã gửi tới Gmail trước khi đăng nhập.");
    if (!current) throw new AccountError(403, "Tài khoản đã bị vô hiệu hóa. Vui lòng liên hệ quản trị viên.");
    const id = uid();
    const jwtValue = jwt.sign({ sid: id }, key, { algorithm: "HS256", issuer, audience, subject: user.id, expiresIn: lifetime });
    const refresh = token();
    await connection("sessions").insert({
      id, user_id: user.id, digest: digest(jwtValue), refresh_token_hash: digest(refresh),
      device, created: now(), expires: stamp(Date.now() + lifetime * 1000),
    });
    return { id: user.id, session_id: id, email: user.email, role: current.role, token: jwtValue, refresh_token: refresh };
  }

  function deliverSession(res, session, client) {
    if (client === "mobile") return session;
    const { token: value, refresh_token: refresh, ...body } = session;
    const options = { ...cookieOptions, maxAge: lifetime * 1000 };
    res.cookie(sessionCookie, value, { ...options, path: "/" });
    res.cookie(refreshCookie, refresh, { ...options, path: "/api/auth" });
    return body;
  }

  async function sendReset(address, value) {
    if (env.DEBUG_RESET_TOKENS === "1" && env.NODE_ENV !== "production") console.info("Development reset code:", value);
    if (!env.SMTP_HOST || !env.SMTP_FROM || !env.PUBLIC_URL) return;
    const transport = nodemailer.createTransport({
      host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 587), requireTLS: true,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
      connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 10000,
    });
    const url = new URL(env.PUBLIC_URL);
    url.searchParams.set("reset", value);
    await transport.sendMail({ from: env.SMTP_FROM, to: address, subject: "NutriMate · Đặt lại mật khẩu",
      text: `Mở liên kết trong vòng 30 phút: ${url}\n\nMã đặt lại trong ứng dụng: ${value}` });
  }

  function mount(router) {
    router.post("/auth/register", async (req, res) => {
      const input = parse(credentials.extend({ email: gmailEmail }), req.body);
      if (!verification.configured()) throw new AccountError(503, "Chưa cấu hình gửi mã Gmail. Bạn có thể dùng đăng nhập Google hoặc liên hệ quản trị viên.");
      res.status(202).json(await verification.register(input, await hashPassword(input.password)));
    });
    router.get("/auth/email/config", (_req, res) => res.json({ gmail_only: true, verification_required: true, email_delivery_available: !!verification.configured() }));
    router.post("/auth/email/request", async (req, res) => {
      const input = parse(z.strictObject({ email: gmailEmail, password }), req.body);
      const user = await db("users as u").leftJoin("emailverifications as v", "v.user_id", "u.id").where("u.email", input.email)
        .first("u.password", "u.is_active", "u.email_verification_required", "v.pending_password", "v.challenge_id");
      if (!user) dummy ??= hashPassword(token());
      const matches = await verifyPassword(user?.pending_password || user?.password || await dummy, input.password);
      if (matches && user?.is_active && user.email_verification_required && user.challenge_id) {
        return res.status(202).json(await verification.resend({ email: input.email, challenge_id: user.challenge_id }));
      }
      res.status(202).json(verification.reply({ challenge_id: uid() }));
    });
    router.post("/auth/email/resend", async (req, res) => res.status(202).json(await verification.resend(req.body)));
    router.post("/auth/email/verify", async (req, res) => { await verification.verify(req.body); res.status(204).end(); });
    router.post("/auth/login", async (req, res) => {
      const input = parse(credentials, req.body);
      const user = await db("users").where({ email: input.email }).first();
      if (!user) dummy ??= hashPassword(token());
      if (!await verifyPassword(user?.password ?? await dummy, input.password) || !user) {
        throw new AccountError(401, "Email hoặc mật khẩu không đúng");
      }
      const session = await ownerWrite(db, user.id, async (trx) => {
        const current = await trx("users").where({ id: user.id }).first();
        if (!current || current.password !== user.password) throw new AccountError(401, "Email hoặc mật khẩu không đúng");
        return createSession(trx, user, input.client, input.device);
      });
      res.json(deliverSession(res, session, input.client));
    });
    router.get("/auth/me", required, async (req, res) => {
      const user = await db("users").where({ id: req.session.user_id }).first("id", "email", "created", "role", "email_verified_at", "email_verification_required");
      if (!user) throw noSession();
      res.json({ ...user, timezone: zone });
    });
    router.get("/auth/sessions", required, async (req, res) => {
      const rows = await db("sessions").where({ user_id: req.session.user_id }).whereNull("revoked").where("expires", ">", now())
        .orderBy("created", "desc");
      res.json(rows.map((row) => ({ id: row.id, device: row.device, created: row.created,
        last_seen: row.last_seen ?? row.created, current: row.id === req.session.id })));
    });
    router.delete("/auth/sessions/:id", required, async (req, res) => {
      const condition = { id: req.params.id, user_id: req.session.user_id };
      if (!await db("sessions").where(condition).first("id")) throw new AccountError(403, "Không có quyền thực hiện thao tác này");
      await db("sessions").where(condition).whereNull("revoked").update({ revoked: now() });
      if (req.params.id === req.session.id) clear(res);
      res.status(204).end();
    });
    router.post("/auth/logout", required, async (req, res) => {
      await db("sessions").where({ id: req.session.id }).whereNull("revoked").update({ revoked: now() });
      clear(res);
      res.status(204).end();
    });
    const change = async (req, res) => {
      const input = parse(z.object({ current_password: z.string().min(1).max(128), new_password: password }), req.body);
      const id = req.session.user_id;
      const user = await db("users").where({ id }).first();
      if (!await verifyPassword(user.password, input.current_password)) throw new AccountError(400, "Mật khẩu hiện tại không đúng");
      if (input.new_password === input.current_password) throw new AccountError(400, "Mật khẩu mới phải khác mật khẩu hiện tại");
      const changed = await hashPassword(input.new_password);
      await ownerWrite(db, id, async (trx) => {
        if (!await identify(req, trx)) throw noSession();
        if (!await trx("users").where({ id, password: user.password }).update({ password: changed, revision: trx.raw("revision + 1") }))
          throw new AccountError(409, "Mật khẩu vừa thay đổi. Vui lòng thử lại.");
        await trx("sessions").where({ user_id: id }).whereNot({ id: req.session.id }).whereNull("revoked").update({ revoked: now() });
      });
      res.status(204).end();
    };
    router.post("/auth/password/change", required, change);
    router.put("/auth/password/change", required, change);
    router.post("/auth/password/reset/request", async (req, res) => {
      const input = parse(z.object({ email }), req.body);
      const user = await db("users").where(input).first("id");
      if (user) {
        const value = token();
        await ownerWrite(db, user.id, async (trx) => {
          await trx("passwordresetrequests").where({ user_id: user.id }).whereNull("used").where("expires", ">", now()).update({ expires: now() });
          await trx("passwordresetrequests").insert({ id: uid(), user_id: user.id, token_hash: digest(value), expires: stamp(Date.now() + 1800000) });
        });
        void sendReset(input.email, value).catch(() => console.warn("Password reset email delivery failed."));
      }
      res.status(202).json({ message: resetMessage });
    });
    router.post("/auth/password/reset/confirm", async (req, res) => {
      const input = parse(z.object({ token: z.string().min(20).max(128), new_password: password }), req.body);
      const condition = { token_hash: digest(input.token) };
      const reset = await db("passwordresetrequests").where(condition).whereNull("used").where("expires", ">", now()).first();
      if (!reset) throw invalidReset();
      const changed = await hashPassword(input.new_password);
      await ownerWrite(db, reset.user_id, async (trx) => {
        if (!await trx("passwordresetrequests").where(condition).whereNull("used").where("expires", ">", now()).update({ used: now() }))
          throw invalidReset();
        await trx("emailverifications").where({ user_id: reset.user_id }).whereNull("used_at").update({ pending_password: changed });
        await trx("users").where({ id: reset.user_id }).update({ password: changed, revision: trx.raw("revision + 1") });
        await trx("sessions").where({ user_id: reset.user_id }).whereNull("revoked").update({ revoked: now() });
      });
      res.status(204).end();
    });
    router.get("/auth/push-device", required, async (req, res) => {
      res.json({ enabled: Boolean(await db("pushdevices").where({ session_id: req.session.id }).first("session_id")) });
    });
    router.put("/auth/push-device", required, async (req, res) => {
      const input = parse(pushToken, req.body);
      if (isFcm(input.token) && !fcmEnabled(env)) throw new AccountError(503, "Máy chủ chưa cấu hình thông báo FCM");
      const row = { session_id: req.session.id, token_hash: digest(input.token), token: input.token };
      await ownerWrite(db, req.session.user_id, async (trx) => {
        if (!await identify(req, trx)) throw noSession();
        await trx("pushdevices").where({ session_id: row.session_id }).orWhere({ token_hash: row.token_hash }).delete();
        await trx("pushdevices").insert(row);
      });
      res.json({ enabled: true });
    });
    router.delete("/auth/push-device", required, async (req, res) => {
      await db("pushdevices").where({ session_id: req.session.id }).delete();
      res.status(204).end();
    });
  }

  return { required, identify, touchSession, createSession, deliverSession, mount, verification };
}
