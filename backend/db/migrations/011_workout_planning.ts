import type { Knex } from "knex";

export const config = { transaction: false };

const tables = {
  workout_profiles: "user_id VARCHAR(64) PRIMARY KEY, settings JSON NOT NULL, health_notice_ack_at DATETIME(3) NOT NULL, version INT UNSIGNED NOT NULL",
  workout_plans: "id CHAR(36) PRIMARY KEY, user_id VARCHAR(64) NOT NULL, program_id CHAR(36) NOT NULL, program_version INT UNSIGNED NOT NULL, " +
    "level VARCHAR(16) NOT NULL, goal VARCHAR(16) NOT NULL, track VARCHAR(12) NOT NULL, status VARCHAR(12) NOT NULL, " +
    "total_sessions SMALLINT UNSIGNED NOT NULL, next_seq_no SMALLINT UNSIGNED NOT NULL, recommendation_reason VARCHAR(500) NOT NULL, " +
    "version INT UNSIGNED NOT NULL, started_on DATE NOT NULL, started_at DATETIME(3) NOT NULL, ended_at DATETIME(3), " +
    "request_id CHAR(36) NOT NULL, request_hash CHAR(64) NOT NULL, active_user_id VARCHAR(64) GENERATED ALWAYS AS (IF(status='ACTIVE',user_id,NULL)) STORED, " +
    "UNIQUE (active_user_id), UNIQUE (user_id,request_id), INDEX (user_id,started_at), " +
    "FOREIGN KEY (user_id) REFERENCES workout_profiles(user_id), FOREIGN KEY (program_id,program_version) REFERENCES workout_program_versions(program_id,version)",
  workout_plan_sessions: "id CHAR(36) PRIMARY KEY, plan_id CHAR(36) NOT NULL, source_session_id CHAR(36) NOT NULL, " +
    "seq_no SMALLINT UNSIGNED NOT NULL, week_no TINYINT UNSIGNED NOT NULL, kind VARCHAR(8) NOT NULL, test_kind VARCHAR(8), " +
    "title VARCHAR(120) NOT NULL, minutes SMALLINT UNSIGNED NOT NULL, status VARCHAR(8) NOT NULL, origin JSON NOT NULL, " +
    "workout_id CHAR(36) UNIQUE, done_on DATE, UNIQUE (plan_id,seq_no), INDEX (plan_id,done_on), " +
    "FOREIGN KEY (plan_id) REFERENCES workout_plans(id), FOREIGN KEY (source_session_id) REFERENCES workout_program_sessions(id)",
  workout_plan_items: "plan_session_id CHAR(36) NOT NULL, format VARCHAR(5) NOT NULL, position TINYINT UNSIGNED NOT NULL, " +
    "item_key CHAR(36) NOT NULL, exercise_code VARCHAR(64) NOT NULL, variant_code VARCHAR(64) NOT NULL, sets SMALLINT UNSIGNED NOT NULL, " +
    "target SMALLINT UNSIGNED NOT NULL, rest_seconds SMALLINT UNSIGNED NOT NULL, snapshot JSON NOT NULL, modified BOOLEAN NOT NULL, " +
    "PRIMARY KEY (plan_session_id,format,position), FOREIGN KEY (plan_session_id) REFERENCES workout_plan_sessions(id), " +
    "FOREIGN KEY (exercise_code,variant_code) REFERENCES workout_catalog_variants(exercise_code,code)",
  workout_custom_sets: "id CHAR(36) PRIMARY KEY, user_id VARCHAR(64) NOT NULL, name VARCHAR(120) NOT NULL, version INT UNSIGNED NOT NULL, " +
    "copied_from_plan_session_id CHAR(36), created_at DATETIME(3) NOT NULL, updated_at DATETIME(3) NOT NULL, deleted_at DATETIME(3), INDEX (user_id,deleted_at), " +
    "FOREIGN KEY (copied_from_plan_session_id) REFERENCES workout_plan_sessions(id)",
  workout_custom_set_items: "custom_set_id CHAR(36) NOT NULL, position TINYINT UNSIGNED NOT NULL, exercise_code VARCHAR(64) NOT NULL, " +
    "variant_code VARCHAR(64) NOT NULL, sets SMALLINT UNSIGNED NOT NULL, target SMALLINT UNSIGNED NOT NULL, rest_seconds SMALLINT UNSIGNED NOT NULL, " +
    "snapshot JSON NOT NULL, PRIMARY KEY (custom_set_id,position), FOREIGN KEY (custom_set_id) REFERENCES workout_custom_sets(id), " +
    "FOREIGN KEY (exercise_code,variant_code) REFERENCES workout_catalog_variants(exercise_code,code)",
  workout_custom_set_days: "custom_set_id CHAR(36) NOT NULL, scheduled_date DATE NOT NULL, PRIMARY KEY (custom_set_id,scheduled_date), " +
    "INDEX (scheduled_date), FOREIGN KEY (custom_set_id) REFERENCES workout_custom_sets(id)",
};

export async function up(db: Knex) {
  for (const [name, definition] of Object.entries(tables)) {
    await db.raw(`CREATE TABLE IF NOT EXISTS ?? (${definition})
      ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_cs`, [name]);
  }
}

export async function down(db: Knex) {
  for (const name of Object.keys(tables).reverse()) await db.schema.dropTableIfExists(name);
}
