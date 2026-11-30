import { mkdirSync, rmSync } from "node:fs";

const output = new URL("../dist/", import.meta.url);
rmSync(output, { recursive: true, force: true });
mkdirSync(new URL("db/migrations/", output), { recursive: true });
mkdirSync(new URL("db/seeds/", output), { recursive: true });
