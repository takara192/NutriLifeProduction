import type { Knex } from "knex";

export const config = { transaction: false };

const owner = "user_id CHAR(32) NOT NULL, FOREIGN KEY (user_id) REFERENCES users(id)";
const tables = {
  users: `id CHAR(32) PRIMARY KEY, email VARCHAR(254) NOT NULL UNIQUE, password VARCHAR(255) NOT NULL,
    created VARCHAR(32) NOT NULL, revision INT NOT NULL DEFAULT 1`,
  sessions: `id CHAR(32) PRIMARY KEY, ${owner}, digest CHAR(64) NOT NULL UNIQUE, refresh_token_hash CHAR(64),
    device VARCHAR(100) NOT NULL, created VARCHAR(32) NOT NULL, expires VARCHAR(32) NOT NULL,
    revoked VARCHAR(32), last_seen VARCHAR(32), INDEX session_owner (user_id, revoked, expires)`,
  profiles: `${owner}, PRIMARY KEY (user_id), name VARCHAR(100), birth_date DATE, height_cm DOUBLE,
    weight_kg DOUBLE, activity_level VARCHAR(16), dietary_preferences JSON NOT NULL, allergies JSON NOT NULL`,
  goalversions: `id CHAR(32) PRIMARY KEY, ${owner}, effective_date DATE NOT NULL, calories_target INT NOT NULL,
    protein_g DECIMAL(10,2), carbs_g DECIMAL(10,2), fat_g DECIMAL(10,2), UNIQUE (user_id, effective_date)`,
  draftgoals: `id CHAR(32) PRIMARY KEY, ${owner}, source_text VARCHAR(500) NOT NULL, sessions_per_week INT NOT NULL,
    free_days JSON NOT NULL, reminder_times JSON NOT NULL, created VARCHAR(32) NOT NULL, expires VARCHAR(32), used VARCHAR(32)`,
  setupdrafts: `id CHAR(32) PRIMARY KEY, ${owner}, revision INT NOT NULL DEFAULT 1, source_text TEXT NOT NULL,
    payload JSON NOT NULL, status VARCHAR(24) NOT NULL, expires VARCHAR(32) NOT NULL,
    confirmation_hash CHAR(64), result JSON, INDEX setup_owner (user_id, status, expires)`,
  reminderrules: `id CHAR(32) PRIMARY KEY, ${owner}, type VARCHAR(50) NOT NULL, cron_pattern VARCHAR(120) NOT NULL,
    is_active TINYINT NOT NULL DEFAULT 1, device_tokens JSON NOT NULL, deleted_at VARCHAR(32), active_from DATE,
    active_until DATE, setup_managed TINYINT NOT NULL DEFAULT 0, UNIQUE (user_id, id)`,
  reminderexceptions: `id CHAR(32) PRIMARY KEY, ${owner}, reminder_rule_id CHAR(32), occurrence_date DATE NOT NULL,
    original_time VARCHAR(5) NOT NULL DEFAULT '', action VARCHAR(8) NOT NULL, new_date DATE, new_time VARCHAR(5),
    created VARCHAR(32) NOT NULL, rule_scope CHAR(32) AS (COALESCE(reminder_rule_id, '')) STORED,
    FOREIGN KEY (user_id, reminder_rule_id) REFERENCES reminderrules(user_id, id),
    UNIQUE (user_id, rule_scope, occurrence_date, original_time)`,
  notifications: `id CHAR(32) PRIMARY KEY, ${owner}, reminder_rule_id CHAR(32) NOT NULL, scheduled_at VARCHAR(32) NOT NULL,
    sent_at VARCHAR(32), read_at VARCHAR(32), claim_until VARCHAR(32),
    FOREIGN KEY (user_id, reminder_rule_id) REFERENCES reminderrules(user_id, id),
    UNIQUE (user_id, reminder_rule_id, scheduled_at), INDEX inbox (user_id, scheduled_at, id)`,
  pushdevices: `session_id CHAR(32) PRIMARY KEY, token_hash CHAR(64) NOT NULL UNIQUE, token VARCHAR(512) NOT NULL,
    FOREIGN KEY (session_id) REFERENCES sessions(id)`,
  pushdeliveries: `id CHAR(32) PRIMARY KEY, notification_id CHAR(32) NOT NULL, token_hash CHAR(64) NOT NULL,
    token VARCHAR(512) NOT NULL, status VARCHAR(16) NOT NULL DEFAULT 'pending', attempts INT NOT NULL DEFAULT 0,
    last_error VARCHAR(100), UNIQUE (notification_id, token_hash),
    FOREIGN KEY (notification_id) REFERENCES notifications(id) ON DELETE CASCADE`,
  passwordresetrequests: `id CHAR(32) PRIMARY KEY, ${owner}, token_hash CHAR(64) NOT NULL UNIQUE,
    expires VARCHAR(32) NOT NULL, used VARCHAR(32)`,
  googleidentities: `subject VARCHAR(255) PRIMARY KEY, ${owner}, UNIQUE (user_id), email VARCHAR(254) NOT NULL`,
  googleattempts: `state_hash CHAR(64) PRIMARY KEY, browser_hash CHAR(64), nonce VARCHAR(128) NOT NULL,
    verifier VARCHAR(128) NOT NULL, client VARCHAR(8) NOT NULL, device VARCHAR(100) NOT NULL,
    handoff_challenge VARCHAR(64), link_session_id CHAR(32), expires VARCHAR(32) NOT NULL, used VARCHAR(32),
    FOREIGN KEY (link_session_id) REFERENCES sessions(id)`,
  googlehandoffs: `code_hash CHAR(64) PRIMARY KEY, ${owner}, challenge VARCHAR(64) NOT NULL, device VARCHAR(100) NOT NULL,
    expires VARCHAR(32) NOT NULL, used VARCHAR(32)`,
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
