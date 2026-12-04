import type { Knex } from "knex";

export async function up(database: Knex): Promise<void> {
  await database.schema.createTable("M1VerificationQuantities", (table) => {
    table.engine("InnoDB");
    table.charset("utf8mb4");
    table.collate("utf8mb4_0900_as_cs");
    table.integer("id").primary();
    table.decimal("quantity", 18, 6).notNullable();
  });
}

export async function down(database: Knex): Promise<void> {
  await database.schema.dropTable("M1VerificationQuantities");
}

// MySQL DDL commits implicitly; Knex must not wrap migrations in a transaction.
export const config = { transaction: false };
