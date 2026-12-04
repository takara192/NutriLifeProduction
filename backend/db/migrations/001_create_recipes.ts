import type { Knex } from "knex";

export async function up(db: Knex): Promise<void> {
  const schema = db.schema;
  await schema.createTable("Recipes", (table) => {
    table.engine("InnoDB");
    table.charset("utf8mb4");
    table.collate("utf8mb4_0900_as_cs");
    table.uuid("id").primary();
    table.uuid("ownerId").nullable();
    table.integer("revision").notNullable();
    table.uuid("publishedVersionId").nullable();
    table.uuid("draftVersionId").nullable();
    table.specificType("createdAt", "DATETIME(3)").notNullable().defaultTo(db.fn.now(3));
    table.specificType("updatedAt", "DATETIME(3)").notNullable().defaultTo(db.fn.now(3));
    table.specificType("archivedAt", "DATETIME(3)").nullable();
    table.index(["ownerId", "updatedAt"]);
    table.check("revision >= 1");
  });

  await db.schema.createTable("RecipeVersions", (table) => {
    table.engine("InnoDB");
    table.charset("utf8mb4");
    table.collate("utf8mb4_0900_as_cs");
    table.uuid("id").primary();
    table.uuid("recipeId").notNullable().references("id").inTable("Recipes");
    table.integer("version").notNullable();
    table.string("state", 16).notNullable();
    table.string("title", 150).nullable();
    table.decimal("servings", 18, 6).nullable();
    table.text("instructions", "longtext").nullable();
    table.string("mealTypesJson", 100).notNullable();
    table.specificType("createdAt", "DATETIME(3)").notNullable().defaultTo(db.fn.now(3));
    for (const column of ["energyKcal", "proteinG", "carbG", "fatG"]) {
      table.decimal(column, 18, 6).nullable();
      table.check(`${column} >= 0`);
    }
    table.text("previewJson", "longtext").notNullable();
    table.unique(["recipeId", "version"]);
    table.unique(["recipeId", "id"]);
    table.check("servings > 0");
    table.check("version >= 1");
    table.check("state IN ('DRAFT', 'ACTIVE')");
    table.check("state <> 'ACTIVE' OR (title IS NOT NULL AND servings IS NOT NULL AND energyKcal IS NOT NULL AND proteinG IS NOT NULL AND carbG IS NOT NULL AND fatG IS NOT NULL)");
  });

  await db.schema.alterTable("Recipes", (table) => {
    for (const pointer of ["publishedVersionId", "draftVersionId"]) {
      table.foreign(["id", pointer], `FK_Recipes_${pointer}`)
        .references(["recipeId", "id"]).inTable("RecipeVersions");
    }
  });

  await db.schema.createTable("RecipeIngredients", (table) => {
    table.engine("InnoDB");
    table.charset("utf8mb4");
    table.collate("utf8mb4_0900_as_cs");
    table.uuid("id").primary();
    table.uuid("versionId").notNullable().references("id").inTable("RecipeVersions");
    table.integer("position").notNullable();
    table.uuid("foodId").notNullable();
    table.string("displayName", 150).notNullable();
    table.decimal("amount", 18, 6).notNullable();
    table.string("unit", 24).notNullable();
    table.decimal("normalizedQty", 18, 6).nullable();
    table.string("normalizedUnit", 24).nullable();
    table.text("foodSnapshotJson", "longtext").notNullable();
    table.unique(["versionId", "position"]);
    table.check("position >= 0");
    table.check("amount > 0");
    table.check("normalizedQty > 0");
  });

  await db.schema.createTable("RecipeCreateRequests", (table) => {
    table.engine("InnoDB");
    table.charset("utf8mb4");
    table.collate("utf8mb4_0900_as_cs");
    table.uuid("ownerId").notNullable();
    table.uuid("requestId").notNullable();
    table.string("payloadHash", 64).notNullable();
    table.text("responseJson", "longtext").nullable();
    table.primary(["ownerId", "requestId"]);
  });
}

export async function down(db: Knex): Promise<void> {
  await db.schema.dropTable("RecipeCreateRequests");
  await db.schema.dropTable("RecipeIngredients");
  await db.schema.alterTable("Recipes", (table) => {
    for (const pointer of ["publishedVersionId", "draftVersionId"]) {
      table.dropForeign(["id", pointer], `FK_Recipes_${pointer}`);
    }
  });
  await db.schema.dropTable("RecipeVersions");
  await db.schema.dropTable("Recipes");
}

// MySQL DDL commits implicitly; Knex must not wrap migrations in a transaction.
export const config = { transaction: false };
