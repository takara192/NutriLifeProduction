import type { Knex } from "knex";

export const config = { transaction: false };

const tables = {
  training_goals: `user_id VARCHAR(64) NOT NULL, effective_on CHAR(10) NOT NULL, data_json TEXT NOT NULL,
    PRIMARY KEY (user_id, effective_on)`,
  training_sessions: `id CHAR(36) PRIMARY KEY, user_id VARCHAR(64) NOT NULL, planned_on CHAR(10) NOT NULL,
    scheduled_on CHAR(10) NOT NULL, status VARCHAR(24) NOT NULL, revision INT NOT NULL,
    goal_json TEXT NOT NULL, plan_json MEDIUMTEXT NOT NULL, results_json MEDIUMTEXT NOT NULL,
    started_at CHAR(24), rest_until BIGINT, finished_at CHAR(24), workout_id CHAR(36) UNIQUE,
    summary_json TEXT,
    active_user VARCHAR(64) AS (IF(status = 'ACTIVE', user_id, NULL)) STORED,
    UNIQUE (user_id, planned_on), UNIQUE (user_id, scheduled_on), UNIQUE (active_user),
    INDEX training_sessions_schedule (user_id, scheduled_on),
    FOREIGN KEY (workout_id) REFERENCES workouts(id)`,
};

export async function up(db: Knex) {
  await db.raw("ALTER TABLE workouts ADD COLUMN coach_energy_json TEXT NULL");
  for (const [table, definition] of Object.entries(tables)) {
    await db.raw(`CREATE TABLE IF NOT EXISTS ?? (${definition})
      ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_cs`, [table]);
  }
}

export async function down(db: Knex) {
  for (const table of Object.keys(tables).reverse()) await db.schema.dropTableIfExists(table);
  if (await db.schema.hasColumn("workouts", "coach_energy_json")) {
    await db.raw("ALTER TABLE workouts DROP COLUMN coach_energy_json");
  }
}
