import { readApiConfig } from "../src/config.ts";
import { startServer } from "../src/server.ts";
import { createDevelopmentApi } from "./recipe-api.ts";

const useFixtures = process.env.C1_DEV_FIXTURES === "true";
if (useFixtures && (process.env.NODE_ENV !== "development"
  || !["127.0.0.1", "localhost", "::1"].includes(readApiConfig(process.env).host))) {
  throw new Error("C1 demo sessions require NODE_ENV=development and a loopback API host.");
}
startServer(useFixtures ? createDevelopmentApi : undefined);
