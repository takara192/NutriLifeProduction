import type { Knex } from "knex";

function itemColumns(table: Knex.CreateTableBuilder) {
  table.date("date").notNullable();
  table.string("mealType", 16).notNullable();
  table.uuid("recipeVersionId").notNullable().references("id").inTable("RecipeVersions");
  table.decimal("portions", 18, 6).notNullable();
  table.integer("fromRevision").notNullable();
  table.check("portions > 0 AND fromRevision >= 1");
  table.check("mealType IN ('BREAKFAST', 'LUNCH', 'DINNER', 'SNACK')");
}

export async function up(db: Knex): Promise<void> {
  await db.schema.createTable("WeeklyPlans", (table) => {
    table.engine("InnoDB");
    table.charset("utf8mb4");
    table.collate("utf8mb4_0900_as_cs");
    table.uuid("id").primary();
    table.uuid("userId").notNullable();
    table.date("weekStart").notNullable();
    table.integer("revision").notNullable();
    table.specificType("createdAt", "DATETIME(3)").notNullable().defaultTo(db.fn.now(3));
    table.specificType("updatedAt", "DATETIME(3)").notNullable().defaultTo(db.fn.now(3));
    table.unique(["userId", "weekStart"]);
    table.check("revision >= 1 AND WEEKDAY(weekStart) = 0");
  });
  await db.schema.createTable("PlanItems", (table) => {
    table.engine("InnoDB");
    table.charset("utf8mb4");
    table.collate("utf8mb4_0900_as_cs");
    table.uuid("id").primary();
    table.uuid("planId").notNullable().references("id").inTable("WeeklyPlans");
    itemColumns(table);
    table.string("state", 16).notNullable();
    table.check("state IN ('ACTIVE', 'ARCHIVED')");
    table.index(["planId", "state", "date", "mealType"]);
  });
  await db.schema.createTable("PlanItemHistory", (table) => {
    table.engine("InnoDB");
    table.charset("utf8mb4");
    table.collate("utf8mb4_0900_as_cs");
    table.uuid("planItemId").notNullable().references("id").inTable("PlanItems");
    itemColumns(table);
    table.integer("toRevision").notNullable();
    table.primary(["planItemId", "fromRevision"]);
    table.check("toRevision > fromRevision");
  });
  await db.schema.createTable("PlanRequests", (table) => {
    table.engine("InnoDB");
    table.charset("utf8mb4");
    table.collate("utf8mb4_0900_as_cs");
    table.uuid("userId").notNullable();
    table.string("operation", 16).notNullable();
    table.uuid("requestId").notNullable();
    table.string("payloadHash", 64).notNullable();
    table.text("responseJson", "longtext").nullable();
    table.primary(["userId", "operation", "requestId"]);
  });
}

export async function down(db: Knex): Promise<void> {
  for (const table of ["PlanRequests", "PlanItemHistory", "PlanItems", "WeeklyPlans"]) {
    await db.schema.dropTable(table);
  }
}

// MySQL DDL commits implicitly; Knex must not wrap migrations in a transaction.
export const config = { transaction: false };
