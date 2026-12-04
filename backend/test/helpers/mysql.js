import knex from "knex";
import { readDatabaseConfig } from "../../config.ts";

export function testDatabaseConfig() {
  const config = readDatabaseConfig(process.env);
  if (process.env.NODE_ENV !== "test" || !/^NutriMateTest(?:_[A-Za-z0-9]+)*$/.test(config.connection.database)
    || !["127.0.0.1", "localhost", "::1"].includes(config.connection.host)) {
    throw new Error("Use NODE_ENV=test and a dedicated NutriMateTest schema on loopback.");
  }
  return config;
}

export async function resetTestTables(migration) {
  const config = testDatabaseConfig();
  const db = knex(config);
  try {
    await migration.down(db);
    await migration.up(db);
  } finally {
    await db.destroy();
  }
  return config;
}
