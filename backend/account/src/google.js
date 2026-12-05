import { createHash, timingSafeEqual } from "node:crypto";
import argon2 from "argon2";
import { OAuth2Client } from "google-auth-library";
import { z } from "zod";
import { AccountError, cookies, digest, ownerWrite, parse, stamp, token, uid } from "./common.js";

const cookie = "nutrimate_google";
const prefix = "/api/auth/google";
const challenge = (value) => createHash("sha256").update(value).digest("base64url");
const same = (left, right) => typeof left === "string" && typeof right === "string"
  && Buffer.byteLength(left) === Buffer.byteLength(right) && timingSafeEqual(Buffer.from(left), Buffer.from(right));
const startInput = z.strictObject({
  client: z.enum(["web", "mobile"]), device: z.string().min(1).max(100).default("Google Web"),
  handoff_challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/).nullish(),
});
const invalidAttempt = () => new AccountError(400, "Yêu cầu đăng nhập không hợp lệ hoặc đã hết hạn");
const invalidExchange = () => new AccountError(400, "Mã đăng nhập không hợp lệ hoặc đã hết hạn. Hãy bắt đầu lại");

function settings(env) {
  const id = env.GOOGLE_CLIENT_ID?.trim();
  const secret = env.GOOGLE_CLIENT_SECRET?.trim();
  let callback, web;
  try {
    callback = new URL(env.GOOGLE_REDIRECT_URI?.trim() || "http://localhost:8000/api/auth/google/callback");
    web = new URL(env.GOOGLE_WEB_RETURN_URL?.trim() || "http://localhost:5173/account");
    for (const url of [callback, web]) {
      const loopback = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
      if (url.username || url.password || url.hash || url.protocol !== "https:" && !loopback) throw new Error();
    }
    if (callback.pathname !== prefix + "/callback" || callback.search) throw new Error();
  } catch {
    throw new AccountError(503, "Cấu hình địa chỉ đăng nhập Google chưa hợp lệ");
  }
  return { id, secret, callback, web };
}

// Only call after cryptographic Google ID-token, audience, nonce and email_verified checks.
export async function linkVerifiedGoogleIdentity(trx, credential, attempt, req, auth) {
  const existing = await trx("googleidentities").where({ subject: credential.sub }).first();
  let user;
  if (attempt.link_session_id) {
    const signed = await auth.identify(req, trx);
    if (signed?.id !== attempt.link_session_id) throw new AccountError(401, "Phiên liên kết đã kết thúc");
    user = await trx("users").where({ id: signed.user_id }).forUpdate().first();
    if (user.email !== credential.email || existing && existing.user_id !== user.id) throw new AccountError(409, "email_mismatch");
    const other = await trx("googleidentities").where({ user_id: user.id }).first();
    if (other && other.subject !== credential.sub) throw new AccountError(409, "already_linked");
  } else if (existing) {
    user = await trx("users").where({ id: existing.user_id }).forUpdate().first();
  } else {
    if (!credential.email.endsWith("@gmail.com")) throw new AccountError(400, "gmail_required");
    const pending = await trx("users").where({ email: credential.email }).forUpdate().first();
    if (pending && (!pending.email_verification_required || pending.email_verified_at)) throw new AccountError(409, "link_required");
    if (pending) {
      // The Google-verified owner must never inherit a password chosen by a pre-registration attacker.
      user = pending;
      await trx("users").where({ id: user.id }).update({ password: await argon2.hash(token()), revision: trx.raw("revision + 1") });
      await trx("sessions").where({ user_id: user.id }).whereNull("revoked").update({ revoked: stamp() });
      await trx("passwordresetrequests").where({ user_id: user.id }).whereNull("used").update({ expires: stamp() });
    } else {
      user = { id: uid(), email: credential.email, password: await argon2.hash(token()), created: stamp() };
      await trx("users").insert(user);
    }
  }
  if (user.email !== credential.email) throw new AccountError(409, "email_mismatch");
  await trx("users").where({ id: user.id }).update({ email_verified_at: user.email_verified_at || stamp(), email_verification_required: 0 });
  await trx("emailverifications").where({ user_id: user.id }).update({ used_at: stamp(), code_hash: null, pending_password: null });
  if (existing) await trx("googleidentities").where({ subject: credential.sub }).update({ email: credential.email });
  else await trx("googleidentities").insert({ subject: credential.sub, user_id: user.id, email: credential.email });
  return user;
}


export function mountGoogle(router, db, auth, env) {
  const oidc = new OAuth2Client();
  function configured() {
    const values = settings(env);
    if (!values.id || !values.secret) throw new AccountError(503, "Đăng nhập Google chưa được cấu hình");
    return values;
  }
  function cookieOptions(config) {
    return { path: prefix, httpOnly: true, sameSite: "lax",
      secure: env.COOKIE_SECURE === "1" || config.callback.protocol === "https:" };
  }
  function authorization(attempt, state, config) {
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({ client_id: config.id, redirect_uri: config.callback.href,
      response_type: "code", scope: "openid email", state, nonce: attempt.nonce,
      code_challenge: challenge(attempt.verifier), code_challenge_method: "S256", prompt: "select_account" });
    return url.href;
  }
  function finish(res, config, attempt, { error, handoff } = {}) {
    const native = attempt?.client === "mobile";
    const url = native ? new URL("nutrimate://oauth/google") : new URL(config.web);
    if (native) url.searchParams.set(error ? "error" : "code", error ?? handoff);
    else {
      url.searchParams.set(error ? "google_error" : "google", error ?? "success");
      if (attempt?.link_session_id) url.searchParams.set("google_intent", "link");
    }
    res.clearCookie(cookie, cookieOptions(config));
    res.redirect(303, url.href);
  }

  const table = (connection, state) => connection("googleattempts").where({ state_hash: digest(state) });
  const handoffs = (connection, code) => connection("googlehandoffs").where({ code_hash: digest(code) });
  function begin(link) {
    return async (req, res) => {
      const config = configured();
      const input = parse(startInput, req.body);
      if (input.client === "web") {
        if (req.get("x-nutrimate-client") !== "web" || req.get("sec-fetch-site") === "cross-site")
          throw new AccountError(403, "Thiếu xác nhận yêu cầu từ web");
        if (req.hostname !== config.callback.hostname)
          throw new AccountError(400, "Hãy mở " + config.callback.origin + " để đăng nhập Google");
      } else if (!input.handoff_challenge) {
        throw new AccountError(422, "Ứng dụng cần mã PKCE để đăng nhập Google");
      }
      if (link && input.client !== "web") throw new AccountError(400, "Hãy liên kết Google từ trang Bảo mật trên web");
      const state = token();
      const browser = input.client === "web" ? token() : null;
      const attempt = {
        state_hash: digest(state), browser_hash: browser ? digest(browser) : null, nonce: token(),
        verifier: token() + token().slice(0, 21), client: input.client, device: input.device,
        handoff_challenge: input.handoff_challenge ?? null, link_session_id: link ? req.session.id : null,
        expires: stamp(Date.now() + 600000),
      };
      await db.transaction(async (trx) => {
        await trx("googleattempts").where("expires", "<=", stamp()).delete();
        await trx("googlehandoffs").where("expires", "<=", stamp()).delete();
        await trx("googleattempts").insert(attempt);
      });
      if (browser) {
        res.cookie(cookie, browser, { ...cookieOptions(config), maxAge: 600000 });
        return res.json({ authorization_url: authorization(attempt, state, config) });
      }
      const local = new URL(prefix + "/authorize", config.callback);
      local.searchParams.set("state", state);
      res.json({ authorization_url: local.href });
    };
  }

  async function claims(code, attempt, config) {
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
      body: new URLSearchParams({ client_id: config.id, client_secret: config.secret,
        redirect_uri: config.callback.href, code, code_verifier: attempt.verifier, grant_type: "authorization_code" }),
    });
    if (!response.ok) throw new Error("Google rejected authorization.");
    const { id_token } = await response.json();
    const ticket = await oidc.verifyIdToken({ idToken: id_token, audience: config.id });
    const payload = ticket.getPayload();
    if (!same(payload?.nonce, attempt.nonce) || payload?.email_verified !== true || !payload.sub
      || payload.sub.length > 255 || (payload.azp ?? config.id) !== config.id) throw new Error("Google identity invalid.");
    return { sub: payload.sub, email: z.email().max(254).parse(payload.email).toLowerCase() };
  }

  router.get("/auth/google/config", (_req, res) => {
    try {
      const config = settings(env);
      res.json({ enabled: Boolean(config.id && config.secret), callback_uri: config.callback.href });
    } catch {
      res.json({ enabled: false, callback_uri: null });
    }
  });
  router.get("/auth/google/status", auth.required, async (req, res) => {
    const link = await db("googleidentities").where({ user_id: req.session.user_id }).first("email");
    res.json({ linked: Boolean(link), email: link?.email ?? null });
  });
  router.post("/auth/google/start", begin(false));
  router.post("/auth/google/link/start", auth.required, begin(true));
  router.get("/auth/google/authorize", async (req, res) => {
    const config = configured();
    const { state } = parse(z.object({ state: z.string().min(40).max(128) }), req.query);
    const attempt = await table(db, state).first();
    if (!attempt || attempt.client !== "mobile" || attempt.used || attempt.expires <= stamp()) throw invalidAttempt();
    const browser = token();
    const claimed = await table(db, state).whereNull("browser_hash").whereNull("used").where("expires", ">", stamp())
      .update({ browser_hash: digest(browser) });
    if (!claimed) throw new AccountError(400, "Yêu cầu đăng nhập đã được mở. Hãy bắt đầu lại");
    res.cookie(cookie, browser, { ...cookieOptions(config), maxAge: 600000 });
    res.redirect(303, authorization(attempt, state, config));
  });
  router.get("/auth/google/callback", async (req, res) => {
    const config = configured();
    const input = parse(z.object({ state: z.string().max(128).default(""), code: z.string().max(4096).default(""),
      error: z.string().max(100).default("") }), req.query);
    const attempt = input.state ? await table(db, input.state).first() : null;
    const browser = cookies(req)[cookie];
    if (!attempt || !browser || !same(attempt.browser_hash, digest(browser))) return finish(res, config, attempt, { error: "invalid_state" });
    const claimed = await table(db, input.state).whereNull("used").where("expires", ">", stamp()).update({ used: stamp() });
    if (!claimed) return finish(res, config, attempt, { error: "invalid_state" });
    if (input.error || !input.code) return finish(res, config, attempt, { error: "cancelled" });
    try {
      const credential = await claims(input.code, attempt, config);
      const result = await db.transaction(async (trx) => {
        const user = await linkVerifiedGoogleIdentity(trx, credential, attempt, req, auth);
        if (attempt.client === "web") return { session: await auth.createSession(trx, user, "web", attempt.device) };
        const handoff = token();
        await trx("googlehandoffs").insert({ code_hash: digest(handoff), user_id: user.id,
          challenge: attempt.handoff_challenge, device: attempt.device, expires: stamp(Date.now() + 60000) });
        return { handoff };
      });
      if (result.session) auth.deliverSession(res, result.session, "web");
      return finish(res, config, attempt, result);
    } catch (error) {
      const code = error.code === "ER_DUP_ENTRY" ? "account_changed" : error instanceof AccountError && (error.status === 409 || error.message === "gmail_required")
        ? error.message : "verification_failed";
      return finish(res, config, attempt, { error: code });
    }
  });
  router.post("/auth/google/exchange", async (req, res) => {
    const input = parse(z.strictObject({ code: z.string().min(40).max(128),
      verifier: z.string().min(43).max(128).regex(/^[A-Za-z0-9._~-]+$/) }), req.body);
    const match = await handoffs(db, input.code).first();
    if (!match || !same(match.challenge, challenge(input.verifier))) throw invalidExchange();
    const session = await ownerWrite(db, match.user_id, async (trx) => {
      const claimed = await handoffs(trx, input.code).whereNull("used").where("expires", ">", stamp()).update({ used: stamp() });
      if (!claimed) throw invalidExchange();
      const user = await trx("users").where({ id: match.user_id }).first();
      return auth.createSession(trx, user, "mobile", match.device);
    });
    res.json(session);
  });
}
