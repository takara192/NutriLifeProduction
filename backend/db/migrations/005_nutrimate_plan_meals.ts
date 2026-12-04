import type { Knex } from "knex";

export const config = { transaction: false };

export async function up(db: Knex) {
  if (!(await db.schema.hasTable("nutrimate_plan_meal_drafts"))) await db.schema.createTable("nutrimate_plan_meal_drafts", (table) => {
    table.engine("InnoDB"); table.charset("utf8mb4"); table.collate("utf8mb4_0900_as_cs");
    table.string("id", 36).primary();
    table.string("owner_id", 36).notNullable();
    table.string("request_id", 36).notNullable();
    table.string("plan_item_id", 36).notNullable();
    table.integer("plan_revision").unsigned().notNullable();
    table.text("snapshot", "longtext").notNullable();
    table.decimal("confirmed_portions", 18, 6).nullable();
    table.string("meal_id", 36).nullable();
    table.unique(["owner_id", "request_id"], "plan_meal_draft_owner_request");
  });
  if (!(await db.schema.hasTable("nutrimate_plan_meal_links"))) await db.schema.createTable("nutrimate_plan_meal_links", (table) => {
    table.engine("InnoDB"); table.charset("utf8mb4"); table.collate("utf8mb4_0900_as_cs");
    table.string("meal_id", 36).collate("utf8mb4_unicode_ci").primary();
    table.string("plan_item_id", 36).notNullable().unique();
    table.integer("plan_revision").unsigned().notNullable();
  });
}

export async function down(db: Knex) {
  await db.schema.dropTableIfExists("nutrimate_plan_meal_links");
  await db.schema.dropTableIfExists("nutrimate_plan_meal_drafts");
}
