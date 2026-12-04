import assert from "node:assert/strict";
import { test } from "node:test";
import { createDemoFoodCatalog, demoFoodIds, demoUsers } from "../dev/recipe-catalog.ts";
import { previewInput, validate } from "../src/modules/recipes/recipe-input.ts";
import { calculateRecipeNutrition } from "../src/modules/recipes/recipe-nutrition.ts";

test("recipe nutrition converts units and divides totals without floating-point rounding", async () => {
  const input = {
    title: "Cơm thử", servings: "2",
    ingredients: [{ foodId: demoFoodIds.rice, amount: "0.3", unit: "kg" }],
  };
  const catalog = createDemoFoodCatalog();
  const preview = await calculateRecipeNutrition(catalog, demoUsers.demo1, validate(previewInput, input));
  assert.equal(preview.totals.energyKcal, "360.000000");
  assert.equal(preview.perServing.energyKcal, "180.000000");
  assert.equal(preview.ingredients[0].normalizedQty, "300.000000");
  assert.equal(preview.canPublish, true);
  const resized = await calculateRecipeNutrition(catalog, demoUsers.demo1, validate(previewInput, { ...input, servings: "3" }));
  assert.deepEqual(resized.totals, preview.totals);
  assert.equal(resized.perServing.energyKcal, "120.000000");
});

test("missing input and nutrients stay null while a genuine zero remains zero", async () => {
  const catalog = createDemoFoodCatalog();
  const input = validate(previewInput, {
    title: "Bản nháp", servings: "1", ingredients: [
      { foodId: demoFoodIds.privateFood, amount: "100", unit: "g" },
    ],
  });
  const missing = await calculateRecipeNutrition(catalog, demoUsers.demo1, input);
  assert.equal(missing.totals.carbG, null);
  assert.equal(missing.totals.energyKcal, "95.000000");
  assert.equal(missing.canPublish, false);
  const unavailable = await calculateRecipeNutrition(catalog, demoUsers.demo2, input);
  assert.equal(unavailable.totals.energyKcal, null);
  assert.equal(unavailable.ingredients.length, 0);
  const zero = await calculateRecipeNutrition(catalog, demoUsers.demo1, validate(previewInput, {
    ...input, ingredients: [{ foodId: demoFoodIds.chicken, amount: "100", unit: "g" }],
  }));
  assert.equal(zero.totals.carbG, "0.000000");
  assert.equal(zero.canPublish, true);
});
