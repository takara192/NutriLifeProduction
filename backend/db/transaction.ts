import type { Knex } from "knex";

/** InnoDB aborts a deadlocked transaction; retry its complete database operation. */
export async function transaction<T>(db: Knex, run: (trx: Knex.Transaction) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await db.transaction(run); }
    catch (error) {
      if (attempt >= 2 || !error || typeof error !== "object" || !("code" in error) || error.code !== "ER_LOCK_DEADLOCK") throw error;
    }
  }
}
