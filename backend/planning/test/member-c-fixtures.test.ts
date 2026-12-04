import assert from "node:assert/strict";
import { test } from "node:test";
import { createFGenFixture, createFIntFixture } from "./fixtures/member-c.ts";

test("F-GEN provides date-scoped goals, food restrictions, and three recipe inputs", async () => {
  const fixture = createFGenFixture(["F-B"]);
  const { foodReader, goalReader, mealReader, recipes, userId, weekStart } = fixture;

  const goal = await goalReader.activeAt(userId, weekStart);
  assert.equal(goal?.energyKcal, "1800");
  assert.deepEqual(goal?.avoidedFoodIds, ["F-B"]);
  assert.equal(await goalReader.activeAt(userId, "2026-11-22"), null);
  assert.deepEqual(await mealReader.readConfirmed(userId, weekStart), []);

  const energiesPerServing = await Promise.all(recipes.map(async (recipe) => {
    const food = await foodReader.get(userId, recipe.foodId);
    assert.ok(food?.baseAmount && food.nutrients.energyKcal);
    const recipeEnergy = Number(food.nutrients.energyKcal) * Number(recipe.amount) / Number(food.baseAmount);
    return recipeEnergy / Number(recipe.servings);
  }));
  assert.deepEqual(energiesPerServing, [300, 420, 480]);

  const food = await foodReader.get(userId, "F-A");
  assert.equal(food?.servings.find(({ unit }) => unit === "kg")?.factorToBase, "1000");
});

test("F-INT contains two plan quantities and two actual portions with the same meal source", async () => {
  const before = createFIntFixture();
  const afterMealEdit = createFIntFixture({ editedMeal: true });
  const [initial] = await before.mealReader.readConfirmed(before.userId, before.weekStart);
  const [edited] = await afterMealEdit.mealReader.readConfirmed(before.userId, before.weekStart);

  assert.ok(initial && edited);
  assert.equal(before.initialPlan.reduce((total, item) => total + item.eggs, 0), 3);
  assert.equal(before.updatedPlan.reduce((total, item) => total + item.eggs, 0), 4);
  assert.equal(initial.energyKcal, "300");
  assert.equal(edited.energyKcal, "200");
  assert.deepEqual(initial.source, { planItemId: "P1", planRevision: 1 });
  assert.deepEqual(edited.source, initial.source);
});

test("F-INT keeps private food and confirmed meal lines scoped to the owner", async () => {
  const { foodReader, mealReader, foodId, otherUserId, userId, weekStart } = createFIntFixture();

  assert.equal((await foodReader.get(userId, foodId))?.visibility, "PRIVATE");
  assert.equal(await foodReader.get(otherUserId, foodId), null);
  assert.equal(await foodReader.get(userId, "unknown"), null);
  assert.deepEqual(await mealReader.readConfirmed(otherUserId, weekStart), []);
  assert.deepEqual(await mealReader.readConfirmed(userId, "2026-11-24"), []);
});
