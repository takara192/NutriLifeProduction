import assert from "node:assert/strict";
import { test } from "node:test";
import { readApiConfig, readDatabaseConfig } from "../src/config.ts";

const env = {
  DB_HOST: "127.0.0.1",
  DB_NAME: "NutriMateTest",
  DB_USER: "test-user",
  DB_PASSWORD: "synthetic test value",
};

test("MySQL configuration preserves decimals, Unicode, UTC dates and a bounded pool", () => {
  assert.deepEqual(readApiConfig({}), { host: "127.0.0.1", port: 3000 });
  const database = readDatabaseConfig(env);
  assert.equal(database.client, "mysql2");
  assert.equal(database.pool.min, 0);
  assert.equal(database.pool.max, 5);
  assert.equal(database.connection.port, 3306);
  assert.equal(database.connection.decimalNumbers, false);
  assert.equal(database.connection.jsonStrings, true);
  assert.deepEqual(database.connection.dateStrings, ["DATE"]);
  assert.equal(database.connection.timezone, "Z");
  assert.equal(database.connection.charset, "utf8mb4");
  assert.equal("ssl" in database.connection, false);
  assert.deepEqual(readDatabaseConfig({ ...env, NODE_ENV: "production" }).connection.ssl, { rejectUnauthorized: true, verifyIdentity: true });
});

test("invalid settings fail without including credential values in errors", () => {
  assert.throws(() => readDatabaseConfig({ ...env, DB_PASSWORD: "" }), /DB_PASSWORD/);
  assert.throws(() => readDatabaseConfig({ ...env, DB_POOL_MAX: "0" }), /DB_POOL_MAX/);
  assert.throws(() => readApiConfig({ API_PORT: "65536" }), /API_PORT/);
  assert.throws(() => readDatabaseConfig({ ...env, DB_SSL: "yes" }), /DB_SSL/);
  assert.throws(() => readDatabaseConfig({ ...env, NODE_ENV: "production", DB_SSL: "false" }), /certificate verification/);
});
