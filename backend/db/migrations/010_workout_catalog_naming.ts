import type { Knex } from "knex";

export const config = { transaction: false };

const tableNames = [
  ["workout_v2_exercises", "workout_catalog_exercises"],
  ["workout_v2_variants", "workout_catalog_variants"],
  ["workout_v2_programs", "workout_programs"],
  ["workout_v2_versions", "workout_program_versions"],
  ["workout_v2_weeks", "workout_program_weeks"],
  ["workout_v2_sessions", "workout_program_sessions"],
  ["workout_v2_items", "workout_program_items"],
] as const;

const auditActions = [
  "exercise.create", "exercise.update", "program.open_draft", "program.update", "program.publish",
] as const;

async function migrateNames(db: Knex, forward: boolean) {
  const pairs = tableNames.map(([previous, current]) => forward ? [previous, current] : [current, previous]);
  const before = await Promise.all(pairs.map(([source]) => db.schema.hasTable(source)));
  const after = await Promise.all(pairs.map(([, target]) => db.schema.hasTable(target)));
  if (before.every(Boolean) && after.every(exists => !exists)) {
    await db.raw("RENAME TABLE " + pairs.map(() => "?? TO ??").join(", "), pairs.flat());
  } else if (!before.every(exists => !exists) || !after.every(Boolean)) {
    throw new Error("Workout catalog tables are in an unexpected state. Check schema before retrying.");
  }

  const [previousEditor, currentEditor] = forward ? ["seed-workout-v2", "seed-workout"] : ["seed-workout", "seed-workout-v2"];
  const [previousLock, currentLock] = forward ? ["workout-v2-content", "workout-content"] : ["workout-content", "workout-v2-content"];
  const [previousAction, currentAction] = forward ? ["workout_v2.", "workout."] : ["workout.", "workout_v2."];
  const versionTable = forward ? "workout_program_versions" : "workout_v2_versions";
  await db.transaction(async trx => {
    await trx(versionTable).where({ editor_id: previousEditor }).update({ editor_id: currentEditor });
    for (const suffix of auditActions) {
      await trx("admin_audit").where({ action: previousAction + suffix }).update({ action: currentAction + suffix });
    }
    const previous = await trx("workout_write_locks").where({ user_id: previousLock }).forUpdate().first();
    if (previous) {
      await trx("workout_write_locks").insert({ user_id: currentLock }).onConflict("user_id").ignore();
      await trx("workout_write_locks").where({ user_id: previousLock }).delete();
    }
  });
}

export async function up(db: Knex) {
  await migrateNames(db, true);
}

export async function down(db: Knex) {
  await migrateNames(db, false);
}
