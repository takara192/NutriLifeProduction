import type { Knex } from "knex";

export async function up(db: Knex) {
  await db.raw(`CREATE TABLE workout_runs (
    id CHAR(36) PRIMARY KEY, user_id VARCHAR(64) NOT NULL, source VARCHAR(16) NOT NULL,
    plan_session_id CHAR(36), started_on DATE NOT NULL, started_ms BIGINT UNSIGNED NOT NULL,
    updated_ms BIGINT UNSIGNED NOT NULL, status VARCHAR(16) NOT NULL, device CHAR(36) NOT NULL,
    epoch INT UNSIGNED NOT NULL, revision INT UNSIGNED NOT NULL, active_seconds INT UNSIGNED NOT NULL,
    weight_kg DECIMAL(6,2), snapshot JSON NOT NULL, state JSON NOT NULL, start_hash CHAR(64) NOT NULL, deleted_at DATETIME(3),
    active_user_id VARCHAR(64) GENERATED ALWAYS AS (IF(status='IN_PROGRESS',user_id,NULL)) STORED UNIQUE,
    INDEX(user_id,started_on), INDEX(status,started_on),
    FOREIGN KEY(plan_session_id) REFERENCES workout_plan_sessions(id)
  ) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_cs`);
  await db.raw(`CREATE TABLE workout_run_commands (
    run_id CHAR(36) NOT NULL, command_id CHAR(36) NOT NULL, hash CHAR(64) NOT NULL,
    PRIMARY KEY(run_id,command_id), FOREIGN KEY(run_id) REFERENCES workout_runs(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_cs`);
  await db.raw(`CREATE TABLE workout_adjustments (
    id CHAR(36) PRIMARY KEY, run_id CHAR(36) NOT NULL UNIQUE, plan_id CHAR(36) NOT NULL,
    sequence_no SMALLINT UNSIGNED NOT NULL, direction VARCHAR(8) NOT NULL, changes JSON NOT NULL, undone_at DATETIME(3),
    FOREIGN KEY(run_id) REFERENCES workout_runs(id), FOREIGN KEY(plan_id) REFERENCES workout_plans(id)
  ) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_cs`);
  await db.raw(`CREATE TABLE workout_week_targets (
    user_id VARCHAR(64) NOT NULL, week_start DATE NOT NULL, target TINYINT UNSIGNED NOT NULL,
    PRIMARY KEY(user_id,week_start)
  ) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_cs`);
}
export async function down(db: Knex) {
  for (const name of ["workout_week_targets", "workout_adjustments", "workout_run_commands", "workout_runs"]) await db.schema.dropTableIfExists(name);
}
