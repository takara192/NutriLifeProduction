import assert from "node:assert/strict";
import test from "node:test";
import type { Knex } from "knex";
import { transaction } from "../src/db/transaction.ts";

test("MySQL retries the whole transaction after a deadlock, at most three attempts", async () => {
  let attempts = 0;
  const trx = {} as Knex.Transaction;
  const db = { transaction: (run: (trx: Knex.Transaction) => Promise<string>) => run(trx) } as Knex;
  assert.equal(await transaction(db, async () => {
    if (++attempts < 3) throw Object.assign(new Error("Deadlock"), { code: "ER_LOCK_DEADLOCK" });
    return "committed";
  }), "committed");
  assert.equal(attempts, 3);
  attempts = 0;
  await assert.rejects(transaction(db, async () => {
    attempts++;
    throw Object.assign(new Error("Deadlock"), { code: "ER_LOCK_DEADLOCK" });
  }), /Deadlock/);
  assert.equal(attempts, 3);
});

test("MySQL never replays validation, duplicate-key, or uncertain connection errors", async () => {
  const db = { transaction: (run: (trx: Knex.Transaction) => Promise<never>) => run({} as Knex.Transaction) } as unknown as Knex;
  for (const code of ["VALIDATION_ERROR", "ER_DUP_ENTRY", "ECONNRESET", "ER_LOCK_WAIT_TIMEOUT"]) {
    let attempts = 0;
    await assert.rejects(transaction(db, async () => { attempts++; throw Object.assign(new Error(code), { code }); }), { code });
    assert.equal(attempts, 1);
  }
});
