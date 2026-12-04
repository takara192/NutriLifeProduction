import knex from "knex";
import { readDatabaseConfig } from "../../config.ts";
import { createAccountApp } from "./app.js";
import { pushSender, runScheduler } from "./scheduler.js";

const db = knex(readDatabaseConfig(process.env));
const interval = Number(process.env.SCHEDULER_INTERVAL_SECONDS ?? 60);
if (!Number.isInteger(interval) || interval !== 0 && (interval < 5 || interval > 600)) {
  throw new Error("SCHEDULER_INTERVAL_SECONDS must be 0 or an integer from 5 to 600.");
}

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
    const send = pushSender(process.env);
    let activeJob;
    const tick = () => {
      if (!activeJob) activeJob = runScheduler(db, send).catch((error) =>
        console.error("Reminder job failed", error.code ?? error.name)).finally(() => { activeJob = undefined; });
    };
    const timer = interval ? setInterval(tick, interval * 1000) : undefined;
    if (timer) tick();
    const server = app.listen(port, host, () => console.log(`NutriMate Account API: http://${host}:${port}`));
    for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => {
      clearInterval(timer);
      server.close(async () => {
        await activeJob;
        await db.destroy();
      });
    });
  }
} catch (error) {
  await db.destroy();
  throw error;
}
