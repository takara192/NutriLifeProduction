import { GoogleAuth } from "google-auth-library";
import { digest, json, ownerWrite, stamp, today, uid, unique } from "./common.js";
import { occurrences } from "./reminders.js";
import { fcmEnabled, isFcm } from "./auth.js";

const messages = {
  meal_log: ["Nhắc ghi bữa ăn", "Đã đến giờ ghi bữa ăn của bạn"],
  workout: ["Nhắc tập luyện", "Đã đến giờ tập luyện"],
  meal_plan: ["Nhắc lập thực đơn", "Đã đến giờ lập thực đơn"],
};

export function pushSender(env) {
  const provider = env.PUSH_PROVIDER ?? "expo";
  const credentials = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/firebase.messaging"] });

  async function sendExpo(tokens, title, body, id) {
    if (!["expo", "both"].includes(provider)) return tokens.map((token) => [token, "cancelled"]);
    const valid = tokens.filter((token) => /^(Expo|Exponent)PushToken\[[^\s\[\]]+\]$/.test(token));
    const invalid = tokens.filter((token) => !valid.includes(token)).map((token) => [token, "invalid"]);
    if (!valid.length) return invalid;
    const batch = valid.slice(0, 100);
    try {
      const response = await fetch("https://exp.host/--/api/v2/push/send", {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
        headers: { "Content-Type": "application/json", ...(env.EXPO_ACCESS_TOKEN && { Authorization: "Bearer " + env.EXPO_ACCESS_TOKEN }) },
        body: JSON.stringify(batch.map((to) => ({ to, title, body, sound: "default", data: { notification_id: id } }))),
      });
      if (!response.ok) throw new Error("Expo response not accepted.");
      const { data } = await response.json();
      return [...invalid, ...valid.map((token, index) => [token, data?.[index]?.status === "ok" ? "sent"
        : data?.[index]?.details?.error === "DeviceNotRegistered" ? "invalid" : "pending"])];
    } catch {
      return [...invalid, ...valid.map((token) => [token, "pending"])];
    }
  }

  async function sendFcm(tokens, id) {
    if (!["fcm", "both"].includes(provider)) return tokens.map((token) => [token, "cancelled"]);
    if (!tokens.length) return [];
    const batch = tokens.slice(0, 8);
    try {
      if (!fcmEnabled(env)) throw new Error();
      const bearer = await Promise.race([credentials.getAccessToken(), new Promise((_, reject) => {
        setTimeout(() => reject(new Error("ADC timed out.")), 5000).unref();
      })]);
      const endpoint = `https://fcm.googleapis.com/v1/projects/${env.FCM_PROJECT_ID}/messages:send`;
      const results = await Promise.all(batch.map(async (token) => {
        try {
          const response = await fetch(endpoint, { method: "POST", redirect: "error", signal: AbortSignal.timeout(6000),
            headers: { Authorization: "Bearer " + bearer, "Content-Type": "application/json" },
            body: JSON.stringify({ message: { token: token.slice(4), data: { notification_id: id },
              android: { priority: "HIGH", ttl: "900s" } } }) });
          if (response.ok) return [token, "sent"];
          const data = await response.json();
          if (response.status === 404 && data.error?.details?.some((detail) => detail.errorCode === "UNREGISTERED")) return [token, "invalid"];
        } catch {
          // Retry within the notification window.
        }
        return [token, "pending"];
      }));
      return [...results, ...tokens.slice(8).map((token) => [token, "pending"])];
    } catch {
      return tokens.map((token) => [token, "pending"]);
    }
  }

  return async (tokens, title, body, id) => (await Promise.all([
    sendExpo(tokens.filter((value) => !isFcm(value)), title, body, id),
    sendFcm(tokens.filter(isFcm), id),
  ])).flat();
}

async function recipients(db, rule) {
  const registered = await db("pushdevices as p").join("sessions as s", "s.id", "p.session_id")
    .where("s.user_id", rule.user_id).whereNull("s.revoked").where("s.expires", ">", stamp()).pluck("p.token");
  return unique([...json(rule.device_tokens), ...registered]);
}

async function stage(trx, id, tokens) {
  if (tokens.length) await trx("pushdeliveries").insert(tokens.map((token) => ({
    id: uid(), notification_id: id, token_hash: digest(token), token,
  }))).onConflict(["notification_id", "token_hash"]).merge(["token_hash"]);
}

export async function runScheduler(db, send, now = Date.now()) {
  const minute = Math.floor(now / 60000) * 60000;
  const start = minute - 300000, end = minute + 60000;
  const choices = await occurrences(db, null, today(start), today(end));
  const due = (items) => items.filter((item) => {
    const at = Date.parse(item.date + "T" + item.time + ":00+07:00");
    return item.rule_id && at >= start && at < end;
  });
  const users = unique(due(choices).map((item) => item.user_id));
  let count = 0;
  for (const userId of users) {
    count += await ownerWrite(db, userId, async (trx) => {
      if (!await trx("users").where({ id: userId, is_active: 1, email_verification_required: 0 }).first("id")) return 0;
      let created = 0;
      for (const item of due(await occurrences(trx, userId, today(start), today(end)))) {
        const id = uid();
        const key = { user_id: userId, reminder_rule_id: item.rule_id,
          scheduled_at: stamp(Date.parse(item.date + "T" + item.time + ":00+07:00")) };
        if (await trx("notifications").where(key).first("id")) continue;
        const rule = await trx("reminderrules").where({ id: item.rule_id, user_id: userId }).first();
        await trx("notifications").insert({ ...key, id });
        await stage(trx, id, await recipients(trx, rule));
        created++;
      }
      return created;
    });
  }

  const pending = await db("notifications").whereNull("sent_at").where("scheduled_at", ">=", stamp(start))
    .where("scheduled_at", "<", stamp(end)).orderBy("scheduled_at");
  for (const item of pending) {
    const deadline = stamp(Date.now() + 45000);
    const claim = await ownerWrite(db, item.user_id, async (trx) => {
      if (!await trx("users").where({ id: item.user_id, is_active: 1, email_verification_required: 0 }).first("id")) return null;
      const row = await trx("notifications").where({ id: item.id }).forUpdate().first();
      if (!row || row.sent_at || row.claim_until > stamp()) return null;
      const rule = await trx("reminderrules").where({ id: item.reminder_rule_id, user_id: item.user_id }).first();
      if (!rule?.is_active || rule.deleted_at) {
        await trx("notifications").where({ id: item.id }).delete();
        return null;
      }
      const valid = await recipients(trx, rule);
      const deliveries = trx("pushdeliveries").where({ notification_id: item.id });
      if (!await deliveries.clone().first("id")) await stage(trx, item.id, valid);
      const unsent = await deliveries.clone().where({ status: "pending" });
      const remove = unsent.filter((row) => !valid.includes(row.token)).map((row) => row.id);
      if (remove.length) await deliveries.clone().whereIn("id", remove).update({ status: "cancelled" });
      const targets = unsent.filter((row) => valid.includes(row.token));
      if (!targets.length) {
        await trx("notifications").where({ id: item.id }).update({ sent_at: stamp(), claim_until: null });
        return null;
      }
      await trx("notifications").where({ id: item.id }).update({ claim_until: deadline });
      await deliveries.whereIn("id", targets.map((target) => target.id)).increment("attempts", 1);
      return { rule, tokens: targets.map((target) => target.token) };
    });
    if (!claim) continue;
    const [title, body] = messages[claim.rule.type] ?? ["Nhắc nhở", "Đến giờ nhắc của bạn"];
    let results;
    try { results = new Map(await send(claim.tokens, title, body, item.id)); }
    catch { results = new Map(); }
    await ownerWrite(db, item.user_id, async (trx) => {
      const row = await trx("notifications").where({ id: item.id, claim_until: deadline }).forUpdate().first();
      if (!row) return;
      const invalid = [];
      let complete = true;
      for (const token of claim.tokens) {
        const status = results.get(token) ?? "pending";
        if (status === "invalid") invalid.push(token);
        if (status === "pending") complete = false;
        await trx("pushdeliveries").where({ notification_id: item.id, token_hash: digest(token) })
          .update({ status, last_error: status === "pending" ? "temporary_push_failure" : null });
      }
      if (invalid.length) {
        await trx("pushdevices").whereIn("token_hash", invalid.map(digest)).delete();
        const rule = await trx("reminderrules").where({ id: claim.rule.id }).first();
        await trx("reminderrules").where({ id: claim.rule.id }).update({
          device_tokens: JSON.stringify(json(rule.device_tokens).filter((token) => !invalid.includes(token))),
        });
      }
      await trx("notifications").where({ id: item.id }).update({ claim_until: null, sent_at: complete ? stamp() : null });
    });
  }
  return count;
}
export function startScheduler(db, env) {
  const interval = Number(env.SCHEDULER_INTERVAL_SECONDS ?? 60);
  if (!Number.isInteger(interval) || interval !== 0 && (interval < 5 || interval > 600)) {
    throw new Error("SCHEDULER_INTERVAL_SECONDS must be 0 or an integer from 5 to 600.");
  }
  const send = pushSender(env);
  let activeJob;
  const tick = () => {
    if (!activeJob) {
      activeJob = runScheduler(db, send).catch((error) =>
        console.error("Reminder job failed", error.code ?? error.name)
      ).finally(() => { activeJob = undefined; });
    }
  };
  const timer = interval ? setInterval(tick, interval * 1000) : undefined;
  if (timer) tick();
  return async () => {
    clearInterval(timer);
    await activeJob;
  };
}
