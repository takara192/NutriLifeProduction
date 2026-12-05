import type { Knex } from "knex";

export const config = { transaction: false };

const tables = {
  workout_v2_exercises: `code VARCHAR(64) PRIMARY KEY, name VARCHAR(120) NOT NULL,
    category VARCHAR(16) NOT NULL CHECK (category IN ('WARMUP','MAIN','COOLDOWN')),
    muscles VARCHAR(200) NOT NULL, active BOOLEAN NOT NULL, revision INT UNSIGNED NOT NULL`,
  workout_v2_variants: `exercise_code VARCHAR(64) NOT NULL, code VARCHAR(64) NOT NULL,
    name VARCHAR(120) NOT NULL, difficulty INT UNSIGNED NOT NULL, active BOOLEAN NOT NULL,
    measurement VARCHAR(8) NOT NULL CHECK (measurement IN ('REPS','SECONDS')), details JSON NOT NULL,
    PRIMARY KEY (exercise_code, code), FOREIGN KEY (exercise_code) REFERENCES workout_v2_exercises(code)`,
  workout_v2_programs: `id CHAR(36) PRIMARY KEY, level VARCHAR(16) NOT NULL,
    goal VARCHAR(16) NOT NULL, current_version INT UNSIGNED, UNIQUE (level, goal)`,
  workout_v2_versions: `program_id CHAR(36) NOT NULL, version INT UNSIGNED NOT NULL,
    revision INT UNSIGNED NOT NULL, title VARCHAR(120) NOT NULL, editor_id VARCHAR(64) NOT NULL,
    draft JSON, published_at DATETIME(3), PRIMARY KEY (program_id, version),
    FOREIGN KEY (program_id) REFERENCES workout_v2_programs(id)`,
  workout_v2_weeks: `program_id CHAR(36) NOT NULL, version INT UNSIGNED NOT NULL,
    week_no TINYINT UNSIGNED NOT NULL CHECK (week_no BETWEEN 1 AND 4),
    PRIMARY KEY (program_id, version, week_no),
    FOREIGN KEY (program_id, version) REFERENCES workout_v2_versions(program_id, version)`,
  workout_v2_sessions: `id CHAR(36) PRIMARY KEY, program_id CHAR(36) NOT NULL, version INT UNSIGNED NOT NULL,
    week_no TINYINT UNSIGNED NOT NULL, track VARCHAR(12) NOT NULL, position TINYINT UNSIGNED NOT NULL,
    title VARCHAR(120) NOT NULL, minutes TINYINT UNSIGNED NOT NULL,
    UNIQUE (program_id, version, week_no, track, position),
    FOREIGN KEY (program_id, version, week_no) REFERENCES workout_v2_weeks(program_id, version, week_no)`,
  workout_v2_items: `session_id CHAR(36) NOT NULL, format CHAR(5) NOT NULL CHECK (format IN ('FULL','SHORT')),
    position TINYINT UNSIGNED NOT NULL, exercise_code VARCHAR(64) NOT NULL, variant_code VARCHAR(64) NOT NULL,
    sets SMALLINT UNSIGNED NOT NULL CHECK (sets > 0), target SMALLINT UNSIGNED NOT NULL CHECK (target > 0),
    rest_seconds SMALLINT UNSIGNED NOT NULL, snapshot JSON,
    PRIMARY KEY (session_id, format, position),
    FOREIGN KEY (session_id) REFERENCES workout_v2_sessions(id) ON DELETE CASCADE,
    FOREIGN KEY (exercise_code, variant_code) REFERENCES workout_v2_variants(exercise_code, code)`,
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
