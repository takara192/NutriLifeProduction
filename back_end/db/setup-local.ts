import knex from "knex";
import { readDatabaseConfig } from "../src/config.ts";

const config = readDatabaseConfig(process.env);
if (process.env.NODE_ENV !== "development" || !["127.0.0.1", "localhost", "::1"].includes(config.connection.host)) {
  throw new Error("db:setup:local requires NODE_ENV=development and a loopback MySQL host.");
}

const database = knex({ ...config, connection: { ...config.connection, database: undefined } });
try {
  for (const name of ["NutriMateDev", "NutriMateTest"]) {
    await database.raw("CREATE DATABASE IF NOT EXISTS ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_cs", [name]);
    console.log(`${name} is ready.`);
  }
} finally {
  await database.destroy();
}
