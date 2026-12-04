import type { Knex } from "knex";

export const config = { transaction: false };

const tables = {
  exercise_types: `id VARCHAR(64) PRIMARY KEY, code VARCHAR(64) NOT NULL UNIQUE,
    name VARCHAR(120) NOT NULL, measurement_mode VARCHAR(24) NOT NULL,
    instructions TEXT NOT NULL, is_active TINYINT NOT NULL DEFAULT 1, display_order INT NOT NULL`,
  workouts: `id CHAR(36) PRIMARY KEY, user_id VARCHAR(64) NOT NULL, name VARCHAR(120) NOT NULL,
    started_at CHAR(24) NOT NULL, ended_at CHAR(24), duration_seconds INT NOT NULL CHECK (duration_seconds > 0),
    notes TEXT, request_key VARCHAR(128) NOT NULL, payload_hash CHAR(64) NOT NULL,
    created_at CHAR(24) NOT NULL, revision INT NOT NULL DEFAULT 1, updated_at CHAR(24), deleted_at CHAR(24),
    UNIQUE (user_id, request_key), INDEX workouts_history (user_id, started_at DESC, id DESC)`,
  workout_exercises: `id CHAR(36) PRIMARY KEY, workout_id CHAR(36) NOT NULL, exercise_type_id VARCHAR(64) NOT NULL,
    position INT NOT NULL, code_snapshot VARCHAR(64) NOT NULL, name_snapshot VARCHAR(120) NOT NULL,
    mode_snapshot VARCHAR(24) NOT NULL, continuous_seconds INT CHECK (continuous_seconds > 0), notes TEXT,
    UNIQUE (workout_id, position),
    FOREIGN KEY (workout_id) REFERENCES workouts(id) ON DELETE CASCADE,
    FOREIGN KEY (exercise_type_id) REFERENCES exercise_types(id)`,
  workout_sets: `id CHAR(36) PRIMARY KEY, workout_exercise_id CHAR(36) NOT NULL, position INT NOT NULL,
    reps INT CHECK (reps >= 0), duration_seconds INT CHECK (duration_seconds > 0), ended_early TINYINT NOT NULL,
    notes TEXT, UNIQUE (workout_exercise_id, position),
    FOREIGN KEY (workout_exercise_id) REFERENCES workout_exercises(id) ON DELETE CASCADE`,
  mutation_receipts: `user_id VARCHAR(64) NOT NULL, request_key VARCHAR(128) NOT NULL, operation VARCHAR(32) NOT NULL,
    target_id CHAR(36) NOT NULL, payload_hash CHAR(64) NOT NULL, response_json JSON,
    PRIMARY KEY (user_id, request_key), INDEX receipt_target (user_id, target_id, operation)`,
  workout_drafts: `id CHAR(36) PRIMARY KEY, user_id VARCHAR(64) NOT NULL, form_json JSON NOT NULL,
    revision INT NOT NULL, updated_at CHAR(24) NOT NULL, deleted_at CHAR(24),
    completed_workout_id CHAR(36), INDEX drafts_owner (user_id, updated_at DESC)`,
  workout_set_analyses: `capture_id CHAR(36) PRIMARY KEY, user_id VARCHAR(64) NOT NULL,
    workout_set_id CHAR(36) NOT NULL UNIQUE, data_json MEDIUMTEXT NOT NULL CHECK (JSON_VALID(data_json)),
    FOREIGN KEY (workout_set_id) REFERENCES workout_sets(id) ON DELETE CASCADE`,
  motion_leases: `user_id VARCHAR(64) PRIMARY KEY, capture_id CHAR(36) NOT NULL,
    controller_id CHAR(36) NOT NULL, lease_token CHAR(36) NOT NULL, draft_id CHAR(36), expires_at BIGINT NOT NULL`,
  activity_timers: `capture_id CHAR(36) PRIMARY KEY, user_id VARCHAR(64) NOT NULL,
    workout_exercise_id CHAR(36) NOT NULL UNIQUE, data_json TEXT NOT NULL CHECK (JSON_VALID(data_json)),
    FOREIGN KEY (workout_exercise_id) REFERENCES workout_exercises(id) ON DELETE CASCADE`,
  hc_connections: `user_id VARCHAR(64) NOT NULL, scope_id CHAR(36) NOT NULL, permission_status VARCHAR(32) NOT NULL,
    checked_at CHAR(24) NOT NULL, accepting TINYINT NOT NULL DEFAULT 1, PRIMARY KEY (user_id, scope_id)`,
  hc_imports: `id CHAR(36) PRIMARY KEY, user_id VARCHAR(64) NOT NULL, scope_id CHAR(36) NOT NULL,
    record_id VARCHAR(128) NOT NULL, origin VARCHAR(200) NOT NULL, source_modified_at CHAR(24) NOT NULL,
    name VARCHAR(120) NOT NULL, exercise_code VARCHAR(64) NOT NULL, started_at CHAR(24) NOT NULL,
    ended_at CHAR(24) NOT NULL, duration_seconds INT NOT NULL, status VARCHAR(32) NOT NULL, revision INT NOT NULL,
    source_hash VARCHAR(64) NOT NULL, created_at CHAR(24) NOT NULL, updated_at CHAR(24) NOT NULL,
    deleted_at CHAR(24), decision VARCHAR(32), UNIQUE (user_id, scope_id, origin, record_id),
    INDEX hc_history (user_id, started_at DESC)`,
  workout_write_locks: "user_id VARCHAR(64) PRIMARY KEY",
};

export async function up(db: Knex) {
  for (const [table, definition] of Object.entries(tables)) {
    await db.raw(`CREATE TABLE IF NOT EXISTS ?? (${definition})
      ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_cs`, [table]);
  }
}

export async function down(db: Knex) {
  for (const table of Object.keys(tables).reverse()) await db.schema.dropTableIfExists(table);
}
