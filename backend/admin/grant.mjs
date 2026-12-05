import knex from "knex";
import { readDatabaseConfig } from "../config.ts";
import { stamp } from "../account/src/common.js";
import { audit } from "./routes.js";

const email = process.argv.slice(2).filter(v => v !== "--")[0]?.trim().toLowerCase();
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Usage: pnpm admin:grant -- user@example.com (existing account only)");
const db = knex(readDatabaseConfig(process.env));
try {
  await db.transaction(async trx => {
    await trx("admin_lock").where({ id: 1 }).forUpdate().first();
    const user = await trx("users").where({ email }).forUpdate().first("id", "role", "is_active", "email_verification_required");
    if (!user) throw new Error("Account not found. Register a normal account first.");
    if (user.email_verification_required) throw new Error("Verify the Gmail address before granting administrator access.");
    if (!user.is_active) throw new Error("Account is disabled.");
    if (user.role === "admin") { console.log("Account already has administrator access."); return; }
    await trx("users").where({ id: user.id }).update({ role: "admin", revision: trx.raw("revision + 1") });
    await trx("sessions").where({ user_id: user.id }).whereNull("revoked").update({ revoked: stamp() });
    await audit(trx, user.id, "admin.bootstrap_cli", user.id, { source: "database operator CLI" });
    console.log("Administrator access granted. Sign in again to use administrator access.");
  });
} finally { await db.destroy(); }
