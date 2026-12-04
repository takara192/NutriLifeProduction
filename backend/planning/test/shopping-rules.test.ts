import assert from "node:assert/strict";
import test from "node:test";
import { createDemoFoodCatalog, demoFoodIds, demoUsers } from "../dev/recipe-catalog.ts";
import { calculateRecipeNutrition } from "../src/modules/recipes/recipe-nutrition.ts";
import { deriveShoppingGroups, reconcileShoppingItem } from "../src/modules/shopping/shopping-rules.ts";

async function source(id: string, amount: string, unit: string, servings = "1", portions = "1", foodId = demoFoodIds.rice) {
  const preview = await calculateRecipeNutrition(createDemoFoodCatalog(), demoUsers.demo1, {
    title: "Công thức test", servings, mealTypes: [], instructions: null,
    ingredients: [{ foodId, amount, unit, displayName: null }],
  });
  return {
    dish: { id, title: "Công thức test", recipeVersionId: `version-${id}`, portions },
    recipe: { servings, ingredients: preview.ingredients.map((ingredient) => ({ ...ingredient, id: `ingredient-${id}` })) },
  };
}

test("C3 F-GEN groups 21 meals into 3,150 g of each of three ingredients", async () => {
  const sources = await Promise.all([demoFoodIds.rice, demoFoodIds.greens, demoFoodIds.chicken].flatMap((foodId, index) =>
    Array.from({ length: 7 }, (_, day) => source(`p-${index}-${day}`, "300", "g", "1", "1.5", foodId))));
  const groups = deriveShoppingGroups(sources);
  assert.equal(groups.length, 3);
  assert.ok(groups.every(({ computedQty, contributions }) => computedQty === "3150.000000" && contributions.length === 7));
});

test("C3 F-INT derives egg demand from 3 to 4 when the dinner source changes", async () => {
  const lunch = await source("p1", "2", "quả", "1", "1", demoFoodIds.eggs);
  const dinner = await source("p2", "1", "quả", "1", "1", demoFoodIds.eggs);
  const replacement = await source("p2", "2", "quả", "1", "1", demoFoodIds.eggs);
  assert.equal(deriveShoppingGroups([lunch, dinner])[0].computedQty, "3.000000");
  assert.equal(deriveShoppingGroups([lunch, replacement])[0].computedQty, "4.000000");
});

test("C3 groups 150 g and 0.2 kg using the pinned conversion and keeps different foods separate", async () => {
  const groups = deriveShoppingGroups(await Promise.all([
    source("p1", "150", "g"), source("p2", "0.2", "kg"), source("p3", "150", "g", "1", "1", demoFoodIds.greens),
  ]));
  assert.equal(groups.length, 2);
  const rice = groups.find(({ foodId }) => foodId === demoFoodIds.rice)!;
  assert.equal(rice.unit, "g");
  assert.equal(rice.computedQty, "350.000000");
  assert.deepEqual(rice.contributions.map(({ quantity }) => quantity), ["150.000000", "200.000000"]);
});

test("C3 keeps a unit with missing conversion separate instead of treating it as grams or zero", async () => {
  const groups = deriveShoppingGroups(await Promise.all([source("p1", "150", "g"), source("p2", "2", "hộp")]));
  assert.deepEqual(groups.map(({ unit, computedQty }) => ({ unit, computedQty })), [
    { unit: "g", computedQty: "150.000000" }, { unit: "hộp", computedQty: "2.000000" },
  ]);
});

test("C3 rounds after aggregating three thirds and rejects totals overflowing DECIMAL(18,6)", async () => {
  const thirds = await Promise.all([1, 2, 3].map((id) => source(`p${id}`, "1", "g", "3")));
  assert.equal(deriveShoppingGroups(thirds)[0].computedQty, "1.000000");
  const large = await source("p4", "999999999999", "g", "1", "2");
  assert.throws(() => deriveShoppingGroups([large]), { code: "SHOPPING_QUANTITY_OUT_OF_RANGE" });
  assert.throws(() => deriveShoppingGroups([{ ...thirds[0], recipe: { ...thirds[0].recipe, servings: null } }]), { code: "RECIPE_SNAPSHOT_INVALID" });
});

test("C3 fingerprint ignores ordering and unrelated dishes but detects replacing an equal-quantity source", async () => {
  const sources = await Promise.all([source("p1", "150", "g"), source("p2", "0.2", "kg")]);
  const original = deriveShoppingGroups(sources)[0];
  assert.deepEqual(deriveShoppingGroups([...sources].reverse())[0], original);
  const unrelated = await source("p3", "100", "g", "1", "1", demoFoodIds.greens);
  assert.deepEqual(deriveShoppingGroups([...sources, unrelated]).find(({ foodId }) => foodId === demoFoodIds.rice), original);
  const replacement = { ...sources[1], dish: { ...sources[1].dish, recipeVersionId: "new-version" } };
  const changed = deriveShoppingGroups([sources[0], replacement])[0];
  assert.equal(changed.computedQty, original.computedQty);
  assert.notEqual(changed.sourceFingerprint, original.sourceFingerprint);
});

test("C3 preserves purchased/review status on identical sources and requires review when changed or restored", () => {
  const next = { computedQty: "4.000000", sourceFingerprint: "same-source" };
  const previous = { ...next, previousComputedQty: "3.000000", status: "PURCHASED" as const };
  assert.deepEqual(reconcileShoppingItem(undefined, next), { unchanged: false, status: "PENDING", previousComputedQty: null });
  assert.deepEqual(reconcileShoppingItem(previous, next), { unchanged: true, status: "PURCHASED", previousComputedQty: "3.000000" });
  assert.equal(reconcileShoppingItem({ ...previous, status: "NEEDS_REVIEW" }, next).status, "NEEDS_REVIEW");
  assert.deepEqual(reconcileShoppingItem(previous, { ...next, sourceFingerprint: "different-source" }),
    { unchanged: false, status: "NEEDS_REVIEW", previousComputedQty: "4.000000" });
  assert.deepEqual(reconcileShoppingItem(previous, { ...next, computedQty: "5.000000" }),
    { unchanged: false, status: "NEEDS_REVIEW", previousComputedQty: "4.000000" });
  assert.equal(reconcileShoppingItem({ ...previous, status: "ARCHIVED" }, next).status, "NEEDS_REVIEW");
});
