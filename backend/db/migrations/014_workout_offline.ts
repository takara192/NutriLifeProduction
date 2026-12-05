import type { Knex } from "knex";

export async function up(db: Knex) {
  await db.raw(`CREATE TABLE workout_offline_preparations (
    id CHAR(36) PRIMARY KEY, user_id VARCHAR(64) NOT NULL, device CHAR(36) NOT NULL,
    source VARCHAR(16) NOT NULL, snapshot JSON NOT NULL, weight_kg DECIMAL(6,2),
    created_ms BIGINT UNSIGNED NOT NULL, used_run CHAR(36) UNIQUE, request_hash CHAR(64),
    INDEX(user_id,device,created_ms)
  ) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_cs`);
}
export async function down(db: Knex) {
  await db.schema.dropTableIfExists("workout_offline_preparations");
}
