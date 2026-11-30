import { fileURLToPath } from "node:url";
import knex from "knex";
import { readDatabaseConfig } from "../src/config.ts";

const command = process.argv[2];
if (command !== "migrate" && command !== "seed") {
  throw new Error("Expected 'migrate' or 'seed'.");
}
if (command === "seed" && !["development", "test"].includes(process.env.NODE_ENV ?? "")) {
  throw new Error("Set NODE_ENV to development or test to run seeds.");
}

const database = knex(readDatabaseConfig(process.env));
try {
  if (command === "migrate") {
    const [batch, migrations] = await database.migrate.latest({
      directory: fileURLToPath(new URL("./migrations/", import.meta.url)),
      loadExtensions: [".js"],
    });
    console.log(`Migration batch ${batch} applied ${migrations.length} migration(s).`);
  } else {
    const [seeds] = await database.seed.run({
      directory: fileURLToPath(new URL("./seeds/", import.meta.url)),
      loadExtensions: [".js"],
    });
    console.log(`Ran ${seeds.length} seed(s).`);
  }
} finally {
  await database.destroy();
}
