import { AsyncLocalStorage } from "node:async_hooks";
import knex from "knex";
import { readDatabaseConfig } from "../../config.ts";
import { transaction } from "../../db/transaction.ts";

export function openWorkoutDatabase(config, sharedPool) {
  const pool = sharedPool ?? knex(config ?? readDatabaseConfig(process.env));
  const scope = new AsyncLocalStorage();
  const execute = async (sql, values) => {
    const [result] = await (scope.getStore()?.trx ?? pool).raw(sql, values);
    return result;
  };
  async function lockWriter(trx, owner) {
    await trx.raw("INSERT INTO workout_write_locks (user_id) VALUES (?) ON DUPLICATE KEY UPDATE user_id = user_id", [owner]);
  }
  async function scopedWrite(trx, owner, action) {
    await lockWriter(trx, owner);
    return scope.run({ trx, owner }, action);
  }

  return {
    connection: () => scope.getStore()?.trx ?? pool,
    withinTransaction: (trx, action) => scope.run({ trx }, action),
    lockWriter(owner) {
      const trx = scope.getStore()?.trx;
      if (!trx) throw new Error("Workout write lock requires a transaction.");
      return lockWriter(trx, owner);
    },
    prepare(sql) {
      return {
        all: (...values) => execute(sql, values),
        get: async (...values) => (await execute(sql, values))[0],
        run: (...values) => execute(sql, values),
      };
    },
    async read(action) {
      if (scope.getStore()) return action();
      return pool.transaction((trx) => scope.run({ trx }, action), {
        isolationLevel: "repeatable read",
      });
    },
    async write(owner, action) {
      const current = scope.getStore();
      if (current) {
        if (!current.owner) return scopedWrite(current.trx, owner, action);
        if (current.owner !== owner) throw new Error("Workout transaction owner mismatch.");
        return action();
      }
      return transaction(pool, (trx) => scopedWrite(trx, owner, action));
    },
    exec: (sql) => execute(sql, []),
    close: () => sharedPool ? Promise.resolve() : pool.destroy(),
  };
}
