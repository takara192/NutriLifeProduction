import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import knex from "knex";
import { readDatabaseConfig } from "../../src/config.ts";

test("MySQL supports bindings, Knex migrations and seeds, decimal round trips, and transaction rollback", async () => {
  const config = readDatabaseConfig(process.env);
  const databaseName = config.connection.database;
  if (process.env.NODE_ENV !== "test" || !/^NutriMateTest(?:_[a-zA-Z0-9]+)*$/.test(databaseName)) {
    throw new Error("Use NODE_ENV=test and a dedicated NutriMateTest database for this test.");
  }

  const database = knex(config);
  const migrationConfig = {
    directory: fileURLToPath(new URL("./migrations/", import.meta.url)),
    loadExtensions: [".ts"],
    tableName: "knex_migrations_m1_verification",
  };
  const seedConfig = {
    directory: fileURLToPath(new URL("./seeds/", import.meta.url)),
    loadExtensions: [".ts"],
  };
  let migrated = false;
  try {
    const [[connection]] = await database.raw<{ databaseName: string; value: string }[][]>(
      "SELECT DATABASE() AS databaseName, ? AS value",
      ["NutriMate M1"],
    );
    // Windows lower_case_table_names also normalizes database names.
    assert.equal(connection.databaseName.toLowerCase(), databaseName.toLowerCase());
    assert.equal(connection.value, "NutriMate M1");
    const [[session]] = await database.raw<{ timezone: string; isolation: string; collation: string }[][]>(
      "SELECT @@session.time_zone AS timezone, @@session.transaction_isolation AS isolation, @@session.collation_connection AS collation",
    );
    assert.deepEqual(session, { timezone: "+00:00", isolation: "READ-COMMITTED", collation: "utf8mb4_0900_as_cs" });

    await database.migrate.latest(migrationConfig);
    migrated = true;
    assert.equal(await database.schema.hasTable("M1VerificationQuantities"), true);

    await database.seed.run(seedConfig);
    await database.seed.run(seedConfig);
    const readQuantities = () => database("M1VerificationQuantities")
      .select("id", "quantity")
      .orderBy("id");
    assert.deepEqual(await readQuantities(), [{ id: 1, quantity: "999999999999.999999" }]);
    await assert.rejects(database("M1VerificationQuantities").insert({ id: 4, quantity: "1000000000000" }),
      { code: "ER_WARN_DATA_OUT_OF_RANGE" });

    await database.transaction(async (trx) => {
      await trx("M1VerificationQuantities").insert({ id: 2, quantity: 2 });
      await trx("M1VerificationQuantities").where({ id: 2 }).update({ quantity: 3 });
    });
    await assert.rejects(database.transaction(async (trx) => {
      await trx("M1VerificationQuantities").where({ id: 2 }).update({ quantity: 4 });
      await trx("M1VerificationQuantities").insert({ id: 3, quantity: 5 });
      throw new Error("Rollback M1 verification");
    }), /Rollback M1 verification/);
    assert.deepEqual(await readQuantities(), [
      { id: 1, quantity: "999999999999.999999" },
      { id: 2, quantity: "3.000000" },
    ]);

    await database.migrate.rollback(migrationConfig);
    migrated = false;
    assert.equal(await database.schema.hasTable("M1VerificationQuantities"), false);
  } finally {
    try {
      if (migrated) await database.migrate.rollback(migrationConfig);
    } finally {
      await database.destroy();
    }
  }
});
