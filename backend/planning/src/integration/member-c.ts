import { Router } from "express";
import type { RequestHandler } from "express";
import type { Knex } from "knex";
import { requireSession } from "../auth.ts";
import { readMenuAiConfig } from "../../../config.ts";
import type { FoodCatalogReader } from "../modules/recipes/food-reader.ts";
import { createRecipeRouter } from "../modules/recipes/recipe-controller.ts";
import { RecipeRepository } from "../modules/recipes/recipe-repository.ts";
import { uuid, revision as revisionInput, validate } from "../modules/recipes/recipe-input.ts";
import { weekQuery } from "../modules/weekly-plans/planning-input.ts";
import { createMenuModel } from "../modules/weekly-plans/menu-ai.ts";
import type { JsonModel } from "../modules/weekly-plans/menu-ai.ts";
import { createPlanRouter } from "../modules/weekly-plans/plan-controller.ts";
import { PlanRepository } from "../modules/weekly-plans/plan-repository.ts";
import { PlanService } from "../modules/weekly-plans/plan-service.ts";
import type { MealDraftWriter, PlanGoalReader, PlanMealReader } from "../modules/weekly-plans/plan-service.ts";
import { ShoppingService } from "../modules/shopping/shopping-service.ts";

/** Implemented by A/B in the shared application. No fixture fallback. */
export interface MemberCAdapters {
  authenticate: RequestHandler;
  /** A checks CSRF for cookie writes; validates device sessions for Bearer requests. */
  protectWrite: RequestHandler;
  foods: FoodCatalogReader;
  goals: PlanGoalReader;
  meals: PlanMealReader;
  mealDrafts: MealDraftWriter;
}

export function createMemberCModule(
  database: Knex, adapters: MemberCAdapters, menuAi: JsonModel | null = createMenuModel(readMenuAiConfig(process.env)),
) {
  if (typeof adapters.authenticate !== "function" || typeof adapters.protectWrite !== "function"
    || typeof adapters.foods?.get !== "function" || typeof adapters.foods?.search !== "function"
    || typeof adapters.goals?.activeAt !== "function" || typeof adapters.meals?.readConfirmed !== "function"
    || typeof adapters.mealDrafts?.createFromPlan !== "function") {
    throw new Error("Member C requires authentication, write protection and real A/B adapters.");
  }
  const recipes = new RecipeRepository(database);
  const plans = new PlanRepository(database);
  const service = new PlanService(plans, recipes, adapters.goals, adapters.meals, menuAi);
  const shopping = new ShoppingService(database, plans, recipes);
  const router = Router();
  router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  router.use(adapters.authenticate, requireSession);
  router.use((req, res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    return adapters.protectWrite(req, res, next);
  });
  router.use(createRecipeRouter(recipes, adapters.foods));
  router.use(createPlanRouter(service, adapters.mealDrafts, shopping));
  return {
    router,
    // Only call inside trusted backend modules with the authenticated owner's ID.
    readers: {
      readPlan(userId: string, week?: string, revision?: number) {
        const query = validate(weekQuery, { week, revision });
        return service.readPlan(validate(uuid, userId), query.week, query.revision);
      },
      readForDraft(userId: string, planItemId: string, revision: number, trx?: Knex.Transaction) {
        return service.readForDraft(validate(uuid, userId), validate(uuid, planItemId), validate(revisionInput, revision), trx);
      },
    },
  };
}

export type MemberCReaders = ReturnType<typeof createMemberCModule>["readers"];
