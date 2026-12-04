import { calculateRecipeNutrition } from "../../src/modules/recipes/recipe-nutrition.ts";
import type { PlanningRecipe } from "../../src/modules/recipes/recipe-repository.ts";
import { normalizedWeek } from "../../src/modules/weekly-plans/planning-input.ts";
import { canonicalSources } from "../../src/modules/weekly-plans/planning-rules.ts";
import { createFGenFixture } from "./member-c.ts";

/** F-GEN week as planning inputs: seven day sources and three published single-ingredient recipes. */
export async function fGen(avoided?: string[]) {
  const fixture = createFGenFixture(avoided);
  const dates = normalizedWeek(fixture.weekStart);
  const recipes = await Promise.all(fixture.recipes.map(async (recipe): Promise<PlanningRecipe> => {
    const input = { title: recipe.recipeVersionId, servings: recipe.servings, mealTypes: [recipe.mealType],
      instructions: null, ingredients: [{ foodId: recipe.foodId, amount: recipe.amount, unit: recipe.unit, displayName: null }] };
    const preview = await calculateRecipeNutrition(fixture.foodReader, fixture.userId, input);
    return { ...input, id: recipe.recipeVersionId, recipeId: recipe.recipeVersionId, version: 1, state: "ACTIVE",
      createdAt: "", preview, ingredients: preview.ingredients.map((line) => ({ ...line, id: line.foodId })) };
  }));
  const days = await Promise.all(dates.map(async (date) => canonicalSources(date, await fixture.goalReader.activeAt(fixture.userId, date), [])));
  return { days, recipes, userId: fixture.userId };
}
