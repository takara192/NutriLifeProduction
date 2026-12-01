import type { Knex } from "knex";

// Opt-in: import from a shared migration only AFTER A/B migrations exist.
// Kept outside db/migrations so the standalone C development database stays usable.
const links = [
  ["Recipes", "ownerId", "Users", "FK_C_Recipes_Users"],
  ["RecipeCreateRequests", "ownerId", "Users", "FK_C_RecipeRequests_Users"],
  ["WeeklyPlans", "userId", "Users", "FK_C_WeeklyPlans_Users"],
  ["PlanRequests", "userId", "Users", "FK_C_PlanRequests_Users"],
  ["RecipeIngredients", "foodId", "Foods", "FK_C_Ingredients_Foods"],
  ["ShoppingItems", "foodId", "Foods", "FK_C_ShoppingItems_Foods"],
] as const;

export async function up(db: Knex): Promise<void> {
  const schema = db.client.database();
  // Check all prerequisites before the first DDL (MySQL cannot roll DDL back).
  for (const [table, column, source] of links) {
    for (const [tableName, columnName] of [[table, column], [source, "id"]]) {
      const row = await db("information_schema.COLUMNS").where({ TABLE_SCHEMA: schema, TABLE_NAME: tableName, COLUMN_NAME: columnName })
        .first<{ DATA_TYPE: string; CHARACTER_MAXIMUM_LENGTH: number; COLLATION_NAME: string }>();
      const engine = await db("information_schema.TABLES").where({ TABLE_SCHEMA: schema, TABLE_NAME: tableName }).first<{ ENGINE: string }>();
      if (!row || row.DATA_TYPE !== "char" || Number(row.CHARACTER_MAXIMUM_LENGTH) !== 36
        || row.COLLATION_NAME !== "utf8mb4_0900_as_cs" || engine?.ENGINE !== "InnoDB") {
        throw new Error(`Incompatible integration column ${tableName}.${columnName}; require InnoDB CHAR(36) utf8mb4_0900_as_cs.`);
      }
    }
    const keys = await db("information_schema.STATISTICS").where({ TABLE_SCHEMA: schema, TABLE_NAME: source, NON_UNIQUE: 0 })
      .select<{ INDEX_NAME: string; COLUMN_NAME: string }[]>("INDEX_NAME", "COLUMN_NAME");
    if (!keys.some((key) => key.COLUMN_NAME === "id" && keys.filter((other) => other.INDEX_NAME === key.INDEX_NAME).length === 1)) {
      throw new Error(`${source}.id must have a single-column unique key.`);
    }
    const orphan = await db(`${table} as c`).leftJoin(`${source} as s`, `c.${column}`, "s.id")
      .whereNotNull(`c.${column}`).whereNull("s.id").select(db.raw("1 AS found")).first();
    if (orphan) throw new Error(`Orphan references in ${table}.${column}; reconcile data before attaching FK.`);
  }
  for (const [table, column, source, name] of links) {
    const existing = await db("information_schema.KEY_COLUMN_USAGE")
      .where({ CONSTRAINT_SCHEMA: schema, TABLE_NAME: table, CONSTRAINT_NAME: name })
      .first<{ COLUMN_NAME: string; REFERENCED_TABLE_NAME: string; REFERENCED_COLUMN_NAME: string }>();
    if (existing) {
      if (existing.COLUMN_NAME !== column || existing.REFERENCED_TABLE_NAME !== source || existing.REFERENCED_COLUMN_NAME !== "id") {
        throw new Error(`Unexpected existing constraint ${name}.`);
      }
      continue;
    }
    await db.schema.alterTable(table, (builder) => {
      builder.foreign(column, name).references("id").inTable(source).onDelete("RESTRICT").onUpdate("RESTRICT");
    });
  }
}

export async function down(db: Knex): Promise<void> {
  for (const [table, column, , name] of [...links].reverse()) {
    const existing = await db("information_schema.TABLE_CONSTRAINTS")
      .where({ CONSTRAINT_SCHEMA: db.client.database(), TABLE_NAME: table, CONSTRAINT_NAME: name }).first();
    if (existing) await db.schema.alterTable(table, (builder) => { builder.dropForeign(column, name); });
  }
}

export const config = { transaction: false };
