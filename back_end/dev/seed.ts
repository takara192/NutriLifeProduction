import knex from "knex";
import { readDatabaseConfig } from "../src/config.ts";
import { seedDemoRecipes } from "./seed-recipes.ts";

if (process.env.NODE_ENV !== "development" || process.env.C1_DEV_FIXTURES !== "true") {
  throw new Error("Demo seeds require NODE_ENV=development and C1_DEV_FIXTURES=true.");
}
const database = knex(readDatabaseConfig(process.env));
try {
  const planning = process.argv.includes("--weekly-plans");
  await seedDemoRecipes(database, planning);
  console.log(planning ? "Demo recipes for weekly plans are ready." : "C1 demo recipes are ready.");
} finally {
  await database.destroy();
}
