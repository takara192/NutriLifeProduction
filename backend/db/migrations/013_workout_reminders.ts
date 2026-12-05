import type { Knex } from "knex";

export async function up(db: Knex) {
  await db.raw(`CREATE TABLE workout_plan_reminders (
    user_id VARCHAR(64) PRIMARY KEY, rule_id CHAR(32) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_cs`);
}
export async function down(db: Knex) {
  await db.schema.dropTableIfExists("workout_plan_reminders");
}
