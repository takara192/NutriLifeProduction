import { DatabaseSync } from "node:sqlite";
import { realpathSync, statSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import knex from "knex";
import { readDatabaseConfig } from "../config.ts";

// This command only reads old files. Product processes never load node:sqlite.
const accounts = {
  users: ["id", "email", "password", "created", "revision"],
  sessions: ["id", "user_id", "digest", "refresh_token_hash", "device", "created", "expires", "revoked", "last_seen"],
  profiles: ["user_id", "name", "birth_date", "height_cm", "weight_kg", "activity_level", "dietary_preferences", "allergies"],
  goalversions: ["id", "user_id", "effective_date", "calories_target", "protein_g", "carbs_g", "fat_g"],
  draftgoals: ["id", "user_id", "source_text", "sessions_per_week", "free_days", "reminder_times", "created", "expires", "used"],
  setupdrafts: ["id", "user_id", "revision", "source_text", "payload", "status", "expires", "confirmation_hash", "result"],
  reminderrules: ["id", "user_id", "type", "cron_pattern", "is_active", "device_tokens", "deleted_at", "active_from", "active_until", "setup_managed"],
  reminderexceptions: ["id", "user_id", "reminder_rule_id", "occurrence_date", "original_time", "action", "new_date", "new_time", "created"],
  notifications: ["id", "user_id", "reminder_rule_id", "scheduled_at", "sent_at", "read_at", "claim_until"],
  pushdevices: ["session_id", "token_hash", "token"],
  pushdeliveries: ["id", "notification_id", "token_hash", "token", "status", "attempts", "last_error"],
  passwordresetrequests: ["id", "user_id", "token_hash", "expires", "used"],
  googleidentities: ["subject", "user_id", "email"],
  googleattempts: ["state_hash", "browser_hash", "nonce", "verifier", "client", "device", "handoff_challenge", "link_session_id", "expires", "used"],
  googlehandoffs: ["code_hash", "user_id", "challenge", "device", "expires", "used"],
};
const workouts = {
  exercise_types: ["id", "code", "name", "measurement_mode", "instructions", "is_active", "display_order"],
  workouts: ["id", "user_id", "name", "started_at", "ended_at", "duration_seconds", "notes", "request_key", "payload_hash", "created_at", "revision", "updated_at", "deleted_at"],
  workout_exercises: ["id", "workout_id", "exercise_type_id", "position", "code_snapshot", "name_snapshot", "mode_snapshot", "continuous_seconds", "notes"],
  workout_sets: ["id", "workout_exercise_id", "position", "reps", "duration_seconds", "ended_early", "notes"],
  mutation_receipts: ["user_id", "request_key", "operation", "target_id", "payload_hash", "response_json"],
  workout_drafts: ["id", "user_id", "form_json", "revision", "updated_at", "deleted_at", "completed_workout_id"],
  workout_set_analyses: ["capture_id", "user_id", "workout_set_id", "data_json"],
  activity_timers: ["capture_id", "user_id", "workout_exercise_id", "data_json"],
  hc_connections: ["user_id", "scope_id", "permission_status", "checked_at", "accepting"],
  hc_imports: ["id", "user_id", "scope_id", "record_id", "origin", "source_modified_at", "name", "exercise_code", "started_at", "ended_at", "duration_seconds", "status", "revision", "source_hash", "created_at", "updated_at", "deleted_at", "decision"],
};
const groups = [
  { flag: "account", required: ["users"], tables: accounts },
  { flag: "workout", required: ["exercise_types", "workouts", "workout_exercises", "workout_sets"], tables: workouts },
];

function openSource(path) {
  const file = realpathSync(path);
  if (!statSync(file).isFile()) throw new Error("Import source must be a database file.");
  const source = new DatabaseSync(file, { readOnly: true });
  source.exec("BEGIN");
  return source;
}

function utc(value) {
  if (!value) return null;
  const text = value.replace(" ", "T");
  const time = Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(text) ? text : text + "Z");
  if (!Number.isFinite(time)) throw new Error("A legacy notification contains an invalid timestamp.");
  return new Date(time).toISOString().replace(".000Z", "+00:00");
}

function normalize(table, row, columns) {
  if (table === "exercise_types") row.display_order = row.source_order - 1;
  if (table === "workouts") {
    row.revision ??= 1;
    row.updated_at ??= row.created_at;
  }
  if (table === "reminderrules") row.setup_managed ??= 0;
  if (table === "notifications") {
    for (const field of ["scheduled_at", "sent_at", "read_at"]) row[field] = utc(row[field]);
    row.claim_until = null;
  }
  if (table === "mutation_receipts" && row.operation === "draft-save" && JSON.parse(row.response_json)?.form) {
    row.response_json = JSON.stringify({ id: row.target_id });
  }
  return Object.fromEntries(columns.filter((name) => Object.hasOwn(row, name)).map((name) => [name, row[name]]));
}

export async function importLegacy(db, paths) {
  const sources = [];
  try {
    for (const group of groups) {
      if (!paths[group.flag]) continue;
      const source = openSource(paths[group.flag]);
      sources.push({ ...group, source });
      const names = new Set(source.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(({ name }) => name));
      if (group.required.some((table) => !names.has(table))) throw new Error(`The ${group.flag} source is not a recognized NutriMate database.`);
      if (group.flag === "workout" && source.prepare("PRAGMA user_version").get().user_version > 4) {
        throw new Error("The workout source schema is newer than this importer.");
      }
      sources.at(-1).names = names;
    }
    if (!sources.length) throw new Error("Provide --account and/or --workout.");
    return await db.transaction(async (trx) => {
      const counts = {};
      for (const { source, tables, names } of sources) {
        for (const [table, columns] of Object.entries(tables)) {
          // Startup can seed the public catalog. All other destination tables must be empty.
          if (table !== "exercise_types" && await trx(table).first()) {
            throw new Error(`Target already contains ${table} data. Import into an empty account/workout schema.`);
          }
          if (!names.has(table)) continue;
          const selection = table === "exercise_types" ? "rowid AS source_order, *" : "*";
          const insert = async (batch) => {
            if (!batch.length) return;
            const query = trx(table).insert(batch);
            if (table === "exercise_types") {
              for (const row of batch) {
                const matching = await trx(table).where({ id: row.id }).orWhere({ code: row.code }).first("id", "code");
                if (matching && (matching.id !== row.id || matching.code !== row.code)) throw new Error("Conflicting exercise catalog identifiers.");
              }
              query.onConflict("id").merge(columns.filter((column) => !["id", "code"].includes(column)));
            }
            await query;
          };
          let batch = [];
          counts[table] = 0;
          for (const row of source.prepare(`SELECT ${selection} FROM "${table}"`).iterate()) {
            batch.push(normalize(table, row, columns));
            counts[table]++;
            if (batch.length === 100) { await insert(batch); batch = []; }
          }
          await insert(batch);
        }
      }
      return counts;
    });
  } finally {
    for (const { source } of sources) source.close();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { values } = parseArgs({ options: { account: { type: "string" }, workout: { type: "string" }, apply: { type: "boolean" } } });
  if (!values.apply) throw new Error("Use --apply with the paths to verified backup copies. Stop A/D writers before importing.");
  const db = knex(readDatabaseConfig(process.env));
  try {
    console.log(JSON.stringify(await importLegacy(db, values), null, 2));
  } catch (error) {
    // Driver errors may attach SQL parameters that contain legacy account data.
    console.error("Import rolled back.", error.code ?? error.message);
    process.exitCode = 1;
  } finally {
    await db.destroy();
  }
}
