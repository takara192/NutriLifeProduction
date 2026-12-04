import * as workouts from "../../db/migrations/007_workouts_mysql.ts";
import * as training from "../../db/migrations/008_guided_training_mysql.ts";
import { resetTestTables } from "../../test/helpers/mysql.js";
import { openStore } from "../src/store.js";

const migration = {
  async down(db) {
    await training.down(db);
    await workouts.down(db);
  },
  async up(db) {
    await workouts.up(db);
    await training.up(db);
  },
};

export async function openTestStore() {
  return openStore(await resetTestTables(migration));
}
