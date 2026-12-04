import * as migration from "../../db/migrations/007_workouts_mysql.ts";
import { resetTestTables } from "../../test/helpers/mysql.js";
import { openStore } from "../src/store.js";

export async function openTestStore() {
  return openStore(await resetTestTables(migration));
}
