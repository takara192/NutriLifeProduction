import knex from "../backend/node_modules/knex/knex.mjs";
import { readDatabaseConfig } from "../backend/config.ts";
import { hashPassword } from "../backend/account/src/auth.js";
import { stamp, uid } from "../backend/account/src/common.js";

// Integration fixtures only. Real registration and OTP are covered by email-verification.test.js.
// Never send random test addresses through production SMTP or bypass verification over HTTP.
export async function provisionSmokeAccount(email, password) {
  const config = readDatabaseConfig(process.env);
  if (process.env.NODE_ENV !== "test" || !/^NutriMateTest(?:_[A-Za-z0-9]+)*$/.test(config.connection.database)
    || !["127.0.0.1", "localhost", "::1"].includes(config.connection.host)) {
    throw new Error("Smoke accounts require NODE_ENV=test and a separate loopback NutriMateTest schema. Use the same DB as the test server.");
  }
  const db = knex(config);
  try {
    await db("users").insert({ id: uid(), email, password: await hashPassword(password), created: stamp(), email_verified_at: stamp(), email_verification_required: 0 });
  } finally { await db.destroy(); }
}
