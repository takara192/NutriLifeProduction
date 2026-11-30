import type { Knex } from "knex";
import type { Connection, ConnectionOptions } from "mysql2";
import { readFileSync } from "node:fs";

type Environment = Readonly<Record<string, string | undefined>>;

function required(env: Environment, name: string): string {
  const value = env[name];
  if (!value?.trim()) throw new Error(`Missing environment variable ${name}.`);
  return value;
}

function integer(env: Environment, name: string, fallback: number, max: number): number {
  const value = env[name] ?? String(fallback);
  const parsed = Number(value);
  if (!/^\d+$/.test(value) || parsed < 1 || parsed > max) {
    throw new Error(`${name} must be an integer between 1 and ${max}.`);
  }
  return parsed;
}

function boolean(env: Environment, name: string, fallback: boolean): boolean {
  const value = env[name] ?? String(fallback);
  if (value !== "true" && value !== "false") throw new Error(`${name} must be true or false.`);
  return value === "true";
}

export function readApiConfig(env: Environment) {
  return {
    host: env.API_HOST || "127.0.0.1",
    port: integer(env, "API_PORT", 3000, 65535),
  };
}

export function readDatabaseConfig(env: Environment) {
  const useTls = boolean(env, "DB_SSL", env.NODE_ENV === "production");
  if (env.NODE_ENV === "production" && !useTls) {
    throw new Error("Production MySQL connections require TLS and certificate verification.");
  }

  const connection = {
    host: required(env, "DB_HOST").trim(),
    database: required(env, "DB_NAME").trim(),
    user: required(env, "DB_USER").trim(),
    password: required(env, "DB_PASSWORD"),
    port: integer(env, "DB_PORT", 3306, 65535),
    connectTimeout: 5000,
    charset: "utf8mb4",
    timezone: "Z",
    dateStrings: ["DATE"],
    decimalNumbers: false,
    supportBigNumbers: true,
    bigNumberStrings: true,
    jsonStrings: true,
    multipleStatements: false,
    ...(useTls ? { ssl: { rejectUnauthorized: true, verifyIdentity: true, ...(env.DB_SSL_CA_FILE ? { ca: readFileSync(env.DB_SSL_CA_FILE, "utf8") } : {}) } } : {}),
  } satisfies ConnectionOptions;

  return {
    client: "mysql2",
    connection,
    pool: {
      min: 0, max: integer(env, "DB_POOL_MAX", 5, 100),
      afterCreate(connection: Connection, done: (error: Error | null, connection: Connection) => void) {
        connection.query("SET time_zone = '+00:00', character_set_client = 'utf8mb4', character_set_results = 'utf8mb4', collation_connection = 'utf8mb4_0900_as_cs', SESSION transaction_isolation = 'READ-COMMITTED', SESSION sql_mode = 'STRICT_TRANS_TABLES,ONLY_FULL_GROUP_BY,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION'",
          (error) => done(error, connection));
      },
    },
    acquireConnectionTimeout: 10000,
    compileSqlOnError: false,
  } satisfies Knex.Config;
}
