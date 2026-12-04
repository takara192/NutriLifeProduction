import type { Router } from "express";
import knex from "knex";
import type { Knex } from "knex";
import { createApp } from "./app.ts";
import { readApiConfig, readDatabaseConfig } from "../../config.ts";

export function startServer(createApi?: (database: Knex) => Router): void {
  const { host, port } = readApiConfig(process.env);
  const database = knex(readDatabaseConfig(process.env));
  let api: Router | undefined;
  try {
    api = createApi?.(database);
  } catch (error) {
    void database.destroy();
    throw error;
  }
  const app = createApp(() => database.raw("SELECT 1 AS ready"), api);
  const server = app.listen(port, host, () => {
    console.log(`NutriMate API listening on ${host}:${port}.`);
  });

  let closing = false;
  function shutdown(): void {
    if (closing) return;
    closing = true;
    server.close(() => {
      void database.destroy().catch(() => {
        console.error("Could not close the MySQL connection pool.");
        process.exitCode = 1;
      });
    });
  }

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  server.once("error", (error) => {
    console.error(error.message);
    process.exitCode = 1;
    shutdown();
  });
}
