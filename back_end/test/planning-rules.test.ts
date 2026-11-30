import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateRecipeNutrition } from "../src/modules/recipes/recipe-nutrition.ts";
import type { PlanningRecipe } from "../src/modules/recipes/recipe-repository.ts";
import { localToday, normalizedWeek } from "../src/modules/weekly-plans/planning-input.ts";
import { calendarDays, canonicalSources, dish, eligibility, generateWeek, number, rankRecipes, remainingEnergy } from "../src/modules/weekly-plans/planning-rules.ts";
import type { DaySources, MealLine, StoredDish } from "../src/modules/weekly-plans/planning-rules.ts";
import { createFGenFixture } from "./fixtures/member-c.ts";

async function fGen(avoided?: string[]) {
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
  return { days, recipes };
}

test("C2 uses date-only Monday normalization across month and timezone boundaries", () => {
  assert.deepEqual(normalizedWeek("2026-12-06"), [
    "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06",
  ]);
  const now = new Date("2026-11-29T18:00:00Z");
  assert.equal(localToday("Asia/Ho_Chi_Minh", now), "2026-11-30");
  assert.equal(localToday("America/Los_Angeles", now), "2026-11-29");
  assert.throws(() => normalizedWeek("9999-12-31"), /phạm vi/);
});

test("F-GEN fills 21 slots, selects 1.5 portions, totals 12,600 kcal and respects an avoid rule", async () => {
  const { days, recipes } = await fGen();
  const result = generateWeek(days, recipes);
  assert.equal(result.items.length, 21);
  assert.ok(result.items.every((item) => item.portions === "1.500000"));
  assert.deepEqual(result.warnings, []);
  const totals = calendarDays(days, result.items);
  assert.ok(totals.every((day) => day.planned.energyKcal === "1800.000000"));
  assert.equal(totals.reduce((total, day) => total.plus(day.planned.energyKcal!), number(0)).toFixed(6), "12600.000000");
  const restricted = await fGen(["F-B"]);
  const partial = generateWeek(restricted.days, recipes);
  assert.equal(partial.items.length, 14);
  assert.equal(partial.warnings.length, 7);
  assert.ok(partial.warnings.every(({ mealType, code }) => mealType === "LUNCH" && code === "NO_CANDIDATES"));
  const base = restricted.days[0].goal!;
  const unknown = { ...recipes[0], ingredients: recipes[0].ingredients.map((line) => ({
    ...line, foodSnapshot: { ...line.foodSnapshot, tagDataComplete: false },
  })) };
  assert.equal(eligibility(unknown, "BREAKFAST", { ...base, avoidedTags: ["EGG"] }), "UNVERIFIED_INGREDIENT");
});

test("C2 ranks with decimal scores, then weekly usage, version and portion", async () => {
  const { recipes: [base], days: [day] } = await fGen();
  const recipe = (id: string, energyKcal: string, tags: string[]): PlanningRecipe => ({
    ...base, id, preview: { ...base.preview, perServing: { ...base.preview.perServing, energyKcal } },
    ingredients: base.ingredients.map((line) => ({ ...line, foodSnapshot: { ...line.foodSnapshot, tags } })),
  });
  const choices = [recipe("a", "450", []), recipe("b", "550", ["FAVORITE"]), recipe("c", "650", [])];
  const ranking = (day: DaySources, usage: Map<string, number>) =>
    rankRecipes(choices, day, "BREAKFAST", number(500), number(1800), usage);
  assert.deepEqual(ranking(day, new Map())[0].item.recipeVersionId, "a");
  assert.deepEqual(ranking(day, new Map([["a", 1]]))[0].item.recipeVersionId, "b");
  assert.equal(ranking(day, new Map())[0].score.toFixed(6), "0.027778");
  assert.deepEqual(ranking({ ...day, goal: { ...day.goal!, preferences: ["FAVORITE"] } }, new Map())[0].item.recipeVersionId, "b");
});

test("C2 subtracts distinct confirmed lines and only kept unlogged items", async () => {
  const { recipes: [recipe], days: [day] } = await fGen();
  const linked: MealLine = { mealId: "meal", mealItemId: "one", localDate: day.date, mealType: "BREAKFAST",
    revision: 1, energyKcal: "300", source: { planItemId: "logged", planRevision: 1 } };
  const sources = canonicalSources(day.date, day.goal, [
    linked, linked, { ...linked, mealItemId: "two", energyKcal: "400", mealType: "SNACK", source: null },
  ]);
  const slot = { date: day.date, mealType: "BREAKFAST" as const };
  const planned: StoredDish[] = [
    { ...dish(recipe, slot, "1.5"), id: "logged", fromRevision: 1 },
    { ...dish(recipe, slot, "2"), id: "kept", fromRevision: 1 },
    { ...dish(recipe, { ...slot, mealType: "DINNER" }, "1"), id: "replace", fromRevision: 1 },
  ];
  assert.equal(remainingEnergy(sources, planned.slice(0, 2), planned).remaining?.toFixed(6), "500.000000");
  assert.equal(calendarDays([sources], planned)[0].projectedKcal, "1600.000000");
  assert.equal(remainingEnergy({ ...sources, meals: [{ ...linked, source: null }] }, planned, planned).code, "AMBIGUOUS_MEAL");
  assert.equal(remainingEnergy({ ...sources, meals: [{ ...linked, energyKcal: null }] }, planned, planned).code, "UNKNOWN_ACTUAL");
  assert.equal(remainingEnergy({ ...sources, goal: { ...day.goal!, energyKcal: "700" } }, [], []).code, "NO_ENERGY_LEFT");
  assert.equal(remainingEnergy({ ...sources, goal: null }, [], []).code, "MISSING_GOAL");
  const generated = generateWeek([sources], (await fGen()).recipes);
  assert.ok(generated.items.every(({ mealType }) => mealType !== "BREAKFAST"));
  assert.equal(generated.warnings[0].code, "MEAL_RECORDED");
});
