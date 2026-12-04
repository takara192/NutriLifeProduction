import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Knex } from "knex";
import { createMemberCModule } from "./member-c.ts";
import type { MemberCAdapters, MemberCReaders } from "./member-c.ts";
import { createAdapters as createGroupAdapters } from "./group-adapters.ts";
import { mountPlanMeals } from "./plan-meals.ts";
import type { AccountAccess } from "../../../integration/account-session.ts";

export function createIntegratedApi(database: Knex, account?: AccountAccess) {
  const memberC = createMemberCModule(database, createGroupAdapters(database, account));
  mountPlanMeals(memberC.router, database, memberC.readers);
  return memberC.router;
}

/** A deployment-owned JS module; paths resolve from the backend working directory. */
export async function loadIntegratedApi() {
  const path = process.env.MEMBER_C_ADAPTER_MODULE;
  if (!path && process.env.ACCOUNT_API_URL) {
    return createIntegratedApi;
  }
  if (!path) throw new Error("Set MEMBER_C_ADAPTER_MODULE to the real A/B adapter module before starting the integrated API.");
  const module: {
    createAdapters?: (database: Knex) => MemberCAdapters;
    connectMemberC?: (readers: MemberCReaders) => void;
  } = await import(pathToFileURL(resolve(path)).href);
  if (typeof module.createAdapters !== "function") throw new Error("Adapter module must export createAdapters(database).");
  const createAdapters = module.createAdapters;
  return (database: Knex) => {
    const memberC = createMemberCModule(database, createAdapters(database));
    module.connectMemberC?.(memberC.readers);
    return memberC.router;
  };
}
