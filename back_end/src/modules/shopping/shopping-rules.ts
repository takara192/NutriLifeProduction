import { Decimal } from "decimal.js";
import { HttpError } from "../../http-error.ts";
import { hashJson } from "../recipes/recipe-nutrition.ts";
import type { RecipeVersion } from "../recipes/recipe-repository.ts";
import type { StoredDish } from "../weekly-plans/planning-rules.ts";

const Exact = Decimal.clone({ precision: 50, rounding: Decimal.ROUND_HALF_UP });

export type Contribution = { planItemId: string; recipeVersionId: string; ingredientId: string; recipeTitle: string; quantity: string; unit: string };
export type ItemStatus = "PENDING" | "PURCHASED" | "NEEDS_REVIEW" | "ARCHIVED";
type ShoppingSource = {
  dish: Pick<StoredDish, "id" | "recipeVersionId" | "title" | "portions">;
  recipe: Pick<RecipeVersion, "servings" | "ingredients">;
};
type Group = { foodId: string; name: string; unit: string; quantity: Decimal; contributions: Contribution[] };

/** Use pinned recipe snapshots; round the group total only at the storage boundary. */
export function deriveShoppingGroups(sources: readonly ShoppingSource[]) {
  const groups = new Map<string, Group>();
  for (const { dish, recipe } of sources) {
    if (!recipe.servings || !new Exact(recipe.servings).gt(0)) {
      throw new HttpError(409, "RECIPE_SNAPSHOT_INVALID", "Thiếu snapshot khẩu phần công thức.");
    }
    for (const ingredient of recipe.ingredients) {
      const normalized = ingredient.normalizedQty !== null && ingredient.normalizedUnit !== null;
      const unit = normalized ? ingredient.normalizedUnit! : ingredient.unit;
      const amount = normalized ? ingredient.normalizedQty! : ingredient.amount;
      const quantity = new Exact(amount).times(dish.portions).dividedBy(recipe.servings);
      const foodId = ingredient.foodId.toLowerCase();
      const key = JSON.stringify([foodId, unit]);
      const group = groups.get(key) ?? { foodId, name: ingredient.displayName, unit, quantity: new Exact(0), contributions: [] };
      group.quantity = group.quantity.plus(quantity);
      group.contributions.push({ planItemId: dish.id, recipeVersionId: dish.recipeVersionId,
        ingredientId: ingredient.id, recipeTitle: dish.title, quantity: quantity.toFixed(6), unit });
      groups.set(key, group);
    }
  }
  return [...groups.values()].map(({ quantity, ...group }) => {
    group.contributions.sort((a, b) => a.planItemId.localeCompare(b.planItemId) || a.ingredientId.localeCompare(b.ingredientId));
    const sourceFingerprint = hashJson(group.contributions.map(({ planItemId, recipeVersionId, ingredientId, quantity, unit }) =>
      ({ planItemId, recipeVersionId, ingredientId, quantity, unit })));
    const computedQty = quantity.toFixed(6);
    if (new Exact(computedQty).lt(0) || new Exact(computedQty).gte("1000000000000")) {
      throw new HttpError(422, "SHOPPING_QUANTITY_OUT_OF_RANGE", "Lượng mua vượt phạm vi lưu trữ.");
    }
    return { ...group, computedQty, sourceFingerprint };
  }).sort((a, b) => a.foodId.localeCompare(b.foodId) || a.unit.localeCompare(b.unit));
}

export function reconcileShoppingItem(
  previous: { computedQty: string; sourceFingerprint: string; status: ItemStatus; previousComputedQty: string | null } | undefined,
  next: { computedQty: string; sourceFingerprint: string },
) {
  const unchanged = !!previous && previous.sourceFingerprint === next.sourceFingerprint && new Exact(previous.computedQty).eq(next.computedQty);
  const status: ItemStatus = !previous ? "PENDING" : unchanged && previous.status !== "ARCHIVED" ? previous.status : "NEEDS_REVIEW";
  return { unchanged, status, previousComputedQty: previous && !unchanged ? previous.computedQty : previous?.previousComputedQty ?? null };
}

