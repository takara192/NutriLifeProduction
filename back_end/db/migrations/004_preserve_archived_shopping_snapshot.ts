import type { Knex } from "knex";

export async function up(db: Knex): Promise<void> {
  await db.schema.alterTable("ShoppingItems", (table) => {
    // NULL for legacy archives: their old purchase status cannot be reconstructed.
    table.text("archivedSnapshotJson", "longtext").nullable();
  });
}

export async function down(db: Knex): Promise<void> {
  await db.schema.alterTable("ShoppingItems", (table) => { table.dropColumn("archivedSnapshotJson"); });
}

export const config = { transaction: false };
