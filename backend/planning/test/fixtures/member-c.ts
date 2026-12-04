import type {
  FoodNutrients,
  FoodReader,
  FoodSnapshot,
} from "../../src/modules/recipes/food-reader.ts";
import type {
  ActiveGoal,
  ConfirmedMealLine,
  GoalReader,
  MealReader,
  MealType,
} from "../../src/modules/weekly-plans/planning-readers.ts";

// Synthetic values for the F-GEN and F-INT scenarios in SPEC_C_V2.md.
const weekStart = "2026-11-23";
const ownerId = "U1";

function foodPer100g(id: string, name: string, nutrients: FoodNutrients): FoodSnapshot<string> {
  return {
    id,
    name,
    visibility: "PUBLIC",
    active: true,
    baseAmount: "100",
    baseUnit: "g",
    nutrients,
    servings: [{ unit: "g", factorToBase: "1" }, { unit: "kg", factorToBase: "1000" }],
    tags: [],
    tagDataComplete: true,
    dataRevision: 1,
  };
}

const foods = [
  foodPer100g("F-A", "Nguyên liệu A", { energyKcal: "100", proteinG: "5", carbG: "15", fatG: "2" }),
  foodPer100g("F-B", "Nguyên liệu B", { energyKcal: "140", proteinG: "8", carbG: "20", fatG: "3" }),
  foodPer100g("F-C", "Nguyên liệu C", { energyKcal: "160", proteinG: "10", carbG: "18", fatG: "5" }),
] as const;

const recipes = [
  { recipeVersionId: "RV-A", foodId: "F-A", mealType: "BREAKFAST" },
  { recipeVersionId: "RV-B", foodId: "F-B", mealType: "LUNCH" },
  { recipeVersionId: "RV-C", foodId: "F-C", mealType: "DINNER" },
] as const satisfies ReadonlyArray<{ recipeVersionId: string; foodId: string; mealType: MealType }>;

export function createFGenFixture(avoidedFoodIds: readonly string[] = []) {
  const goal: ActiveGoal<string, string> = {
    goalVersionId: "G1",
    effectiveFrom: weekStart,
    energyKcal: "1800",
    preferences: [],
    avoidedFoodIds,
    avoidedTags: [],
    profileRevision: 1,
  };

  const goalReader: GoalReader<string, string, string> = {
    async activeAt(userId, localDate) {
      return userId === ownerId && localDate >= goal.effectiveFrom ? goal : null;
    },
  };
  const foodReader: FoodReader<string, string> = {
    async get(_userId, foodId) {
      return foods.find((food) => food.id === foodId) ?? null;
    },
  };
  const mealReader: MealReader<string, string, string, string> = {
    async readConfirmed() {
      return [];
    },
  };

  return {
    weekStart,
    userId: ownerId,
    recipes: recipes.map((recipe) => ({ ...recipe, amount: "300", unit: "g", servings: "1" })),
    foodReader,
    goalReader,
    mealReader,
  };
}

const eggs: FoodSnapshot<string> = {
  id: "F1",
  name: "Trứng (dữ liệu giả lập)",
  visibility: "PRIVATE",
  active: true,
  baseAmount: "1",
  baseUnit: "quả",
  nutrients: { energyKcal: "200", proteinG: "10", carbG: "4", fatG: "16" },
  servings: [{ unit: "quả", factorToBase: "1" }],
  tags: ["EGG"],
  tagDataComplete: true,
  dataRevision: 1,
};

export function createFIntFixture({ editedMeal = false } = {}) {
  const mealLine: ConfirmedMealLine<string, string, string> = {
    mealId: "M1",
    mealItemId: "MI1",
    localDate: weekStart,
    mealType: "LUNCH",
    energyKcal: editedMeal ? "200" : "300",
    source: { planItemId: "P1", planRevision: 1 },
    revision: editedMeal ? 2 : 1,
  };

  const foodReader: FoodReader<string, string> = {
    async get(userId, foodId) {
      return userId === ownerId && foodId === eggs.id ? eggs : null;
    },
  };
  const mealReader: MealReader<string, string, string, string> = {
    async readConfirmed(userId, localDate) {
      return userId === ownerId && localDate === mealLine.localDate ? [mealLine] : [];
    },
  };

  return {
    weekStart,
    userId: ownerId,
    otherUserId: "U2",
    foodId: eggs.id,
    initialPlan: [{ id: "P1", eggs: 2 }, { id: "P2", eggs: 1 }],
    updatedPlan: [{ id: "P1", eggs: 2 }, { id: "P2", eggs: 2 }],
    foodReader,
    mealReader,
  };
}
