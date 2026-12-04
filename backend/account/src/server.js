import knex from "knex";
import { readDatabaseConfig } from "../../config.ts";
import { createAccountApp } from "./app.js";
import { pushSender, runScheduler, startScheduler } from "./scheduler.js";

const db = knex(readDatabaseConfig(process.env));

try {
  await db.raw("SELECT 1 FROM users LIMIT 0");
  const run = () => runScheduler(db, pushSender(process.env));
  if (process.argv.includes("--schedule-once")) {
    console.log(`Created ${await run()} notification(s).`);
    await db.destroy();
  } else {
    const host = process.env.ACCOUNT_HOST || "127.0.0.1";
    const port = Number(process.env.ACCOUNT_PORT || 8000);
    const app = createAccountApp(db);
    const stopScheduler = startScheduler(db, process.env);
    const server = app.listen(port, host, () => console.log(`NutriMate Account API: http://${host}:${port}`));
    for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => {
      server.close(async () => {
        await stopScheduler();
        await db.destroy();
      });
    });
  }
} catch (error) {
  await db.destroy();
  throw error;
}
