import type { Knex } from "knex";

export async function up(db: Knex): Promise<void> {
  await db.schema.createTable("ShoppingLists", (table) => {
    table.engine("InnoDB");
    table.charset("utf8mb4");
    table.collate("utf8mb4_0900_as_cs");
    table.uuid("id").primary();
    table.uuid("planId").notNullable().references("id").inTable("WeeklyPlans");
    table.unique(["planId"]);
    table.integer("sourceRevision").nullable();
    table.integer("revision").notNullable().defaultTo(0);
    table.string("state", 16).notNullable().defaultTo("STALE");
    table.specificType("updatedAt", "DATETIME(3)").notNullable().defaultTo(db.fn.now(3));
    table.check("revision >= 0 AND (sourceRevision IS NULL OR sourceRevision >= 1)");
    table.check("state IN ('STALE', 'CURRENT')");
  });
  await db.schema.createTable("ShoppingItems", (table) => {
    table.engine("InnoDB");
    table.charset("utf8mb4");
    table.collate("utf8mb4_0900_as_cs");
    table.uuid("id").primary();
    table.uuid("listId").notNullable().references("id").inTable("ShoppingLists");
    table.uuid("foodId").notNullable();
    table.string("name", 160).notNullable();
    table.string("unit", 24).notNullable();
    table.decimal("computedQty", 18, 6).notNullable();
    table.decimal("overrideQty", 18, 6).nullable();
    table.decimal("previousComputedQty", 18, 6).nullable();
    table.string("status", 20).notNullable();
    table.string("sourceFingerprint", 64).notNullable();
    table.text("contributionsJson", "longtext").notNullable();
    table.specificType("updatedAt", "DATETIME(3)").notNullable().defaultTo(db.fn.now(3));
    table.unique(["listId", "foodId", "unit"]);
    table.check("computedQty >= 0 AND (overrideQty IS NULL OR overrideQty >= 0)");
    table.check("status IN ('PENDING', 'PURCHASED', 'NEEDS_REVIEW', 'ARCHIVED')");
    table.index(["listId", "status"]);
  });
}

export async function down(db: Knex): Promise<void> {
  await db.schema.dropTable("ShoppingItems");
  await db.schema.dropTable("ShoppingLists");
}

// MySQL DDL commits implicitly; Knex must not wrap migrations in a transaction.
export const config = { transaction: false };
