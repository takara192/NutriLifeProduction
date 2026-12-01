import { randomBytes } from "node:crypto";
import { Router } from "express";
import type { CookieOptions } from "express";
import type { Knex } from "knex";
import { z } from "zod";
import type { FoodCatalogReader } from "../src/modules/recipes/food-reader.ts";
import { createRecipeRouter } from "../src/modules/recipes/recipe-controller.ts";
import { readMenuAiConfig } from "../src/config.ts";
import { validate } from "../src/modules/recipes/recipe-input.ts";
import { RecipeRepository } from "../src/modules/recipes/recipe-repository.ts";
import { createMenuModel } from "../src/modules/weekly-plans/menu-ai.ts";
import type { JsonModel } from "../src/modules/weekly-plans/menu-ai.ts";
import { createPlanRouter } from "../src/modules/weekly-plans/plan-controller.ts";
import { PlanRepository } from "../src/modules/weekly-plans/plan-repository.ts";
import { PlanService } from "../src/modules/weekly-plans/plan-service.ts";
import { ShoppingService } from "../src/modules/shopping/shopping-service.ts";
import type { PlanGoalReader, PlanMealReader } from "../src/modules/weekly-plans/plan-service.ts";
import { createPlanFixtures, demoGoals } from "./plan-fixtures.ts";
import { createDemoFoodCatalog, demoUsers } from "./recipe-catalog.ts";

const cookieName = "nutrimate_dev_session";
const lifetime = 8 * 60 * 60 * 1000;
const cookieOptions: CookieOptions = { httpOnly: true, sameSite: "strict", path: "/api/v1" };

function readToken(cookies = ""): string | undefined {
  return cookies.split(";").map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
}

export function createDevelopmentApi(
  database: Knex, catalog: FoodCatalogReader = createDemoFoodCatalog(),
  readers?: { goals?: PlanGoalReader; meals?: PlanMealReader; menuAi?: JsonModel | null },
) {
  const api = Router();
  const sessions = new Map<string, { userId: string; expiresAt: number }>();

  api.post("/dev/session", (request, response) => {
    const { account } = validate(z.strictObject({ account: z.enum(["demo1", "demo2"]) }), request.body);
    const previous = readToken(request.headers.cookie);
    if (previous) sessions.delete(previous);
    const now = Date.now();
    for (const [token, session] of sessions) if (session.expiresAt <= now) sessions.delete(token);
    const token = randomBytes(32).toString("hex");
    sessions.set(token, { userId: demoUsers[account], expiresAt: now + lifetime });
    response.cookie(cookieName, token, { ...cookieOptions, maxAge: lifetime }).status(204).end();
  });
  api.delete("/dev/session", (request, response) => {
    const token = readToken(request.headers.cookie);
    if (token) sessions.delete(token);
    response.clearCookie(cookieName, cookieOptions).status(204).end();
  });
  api.use((request, _response, next) => {
    const token = readToken(request.headers.cookie);
    const session = token ? sessions.get(token) : undefined;
    if (session && session.expiresAt > Date.now()) request.auth = { userId: session.userId };
    next();
  });
  const recipes = new RecipeRepository(database);
  const fixtures = createPlanFixtures(database);
  const planRepository = new PlanRepository(database);
  const menuAi = readers && "menuAi" in readers ? readers.menuAi ?? null : createMenuModel(readMenuAiConfig(process.env));
  const plans = new PlanService(planRepository, recipes, readers?.goals ?? demoGoals, readers?.meals ?? fixtures.meals, menuAi);
  const shopping = new ShoppingService(database, planRepository, recipes);
  api.use(createRecipeRouter(recipes, catalog));
  api.use(createPlanRouter(plans, fixtures.writer, shopping));
  api.use(fixtures.demoDraftRoutes(plans));
  return api;
}
