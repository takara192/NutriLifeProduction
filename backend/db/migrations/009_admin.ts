import type { Knex } from "knex";
export const config = { transaction: false };
export async function up(db: Knex) {
  if (!await db.schema.hasColumn("users", "role")) await db.schema.alterTable("users", t => {
    t.string("role", 16).notNullable().defaultTo("member");
    t.boolean("is_active").notNullable().defaultTo(true);
  });
  if (await db.schema.hasTable("foods") && !await db.schema.hasColumn("foods", "is_active")) await db.schema.alterTable("foods", t => {
    t.boolean("is_active").notNullable().defaultTo(true);
    t.integer("revision").notNullable().defaultTo(1);
  });
  if (!await db.schema.hasTable("admin_audit")) await db.schema.createTable("admin_audit", t => {
    t.engine("InnoDB"); t.charset("utf8mb4"); t.collate("utf8mb4_0900_as_cs");
    t.bigIncrements("id"); t.string("actor_id", 32).notNullable();
    t.string("action", 64).notNullable(); t.string("target_id", 120).notNullable();
    t.text("details").notNullable(); t.string("created", 32).notNullable();
    t.index(["created", "id"]);
  });
  if (!await db.schema.hasTable("admin_lock")) {
    await db.schema.createTable("admin_lock", t => { t.integer("id").primary(); });
  }
  await db("admin_lock").insert({ id: 1 }).onConflict("id").ignore();
}
export async function down(db: Knex) {
  await db.schema.dropTableIfExists("admin_audit"); await db.schema.dropTableIfExists("admin_lock");
  if (await db.schema.hasTable("foods") && await db.schema.hasColumn("foods", "is_active")) await db.schema.alterTable("foods", t => { t.dropColumn("is_active"); t.dropColumn("revision"); });
  await db.schema.alterTable("users", t => { t.dropColumn("role"); t.dropColumn("is_active"); });
}
