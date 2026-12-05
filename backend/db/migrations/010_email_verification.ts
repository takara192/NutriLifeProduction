import type { Knex } from "knex";
export const config = { transaction: false };
export async function up(db: Knex) {
  if (!await db.schema.hasColumn("users", "email_verification_required")) await db.schema.alterTable("users", t => {
    // Existing imported accounts retain access; only new registrations require the new flow.
    t.boolean("email_verification_required").notNullable().defaultTo(false);
    t.string("email_verified_at", 32).nullable();
  });
  if (!await db.schema.hasTable("emailverifications")) await db.schema.createTable("emailverifications", t => {
    t.engine("InnoDB"); t.charset("utf8mb4"); t.collate("utf8mb4_0900_as_cs");
    t.string("user_id", 32).primary().references("id").inTable("users");
    t.string("challenge_id", 32).notNullable().unique(); t.string("code_hash", 64).nullable();
    t.string("pending_password", 255).nullable(); t.string("expires", 32).notNullable();
    t.integer("attempts").notNullable().defaultTo(0); t.string("last_sent", 32).notNullable();
    t.string("window_start", 32).notNullable(); t.integer("send_count").notNullable().defaultTo(1);
    t.string("delivery_state", 16).notNullable(); t.string("used_at", 32).nullable();
  });
}
export async function down(db: Knex) {
  await db.schema.dropTableIfExists("emailverifications");
  await db.schema.alterTable("users", t => { t.dropColumn("email_verification_required"); t.dropColumn("email_verified_at"); });
}
