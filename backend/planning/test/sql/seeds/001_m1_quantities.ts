import type { Knex } from "knex";

export async function seed(database: Knex): Promise<void> {
  await database.transaction(async (trx) => {
    await trx("M1VerificationQuantities").where({ id: 1 }).delete();
    await trx("M1VerificationQuantities").insert({
      id: 1,
      quantity: trx.raw("CAST(? AS DECIMAL(18, 6))", ["999999999999.999999"]),
    });
  });
}
