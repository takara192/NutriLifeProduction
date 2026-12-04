import { createHash } from "node:crypto";
import { Decimal } from "decimal.js";
import type { Knex } from "knex";
import type { FieldIssue } from "../../http-error.ts";
import type { FoodNutrients, FoodReader, FoodSnapshot } from "./food-reader.ts";
import { decimalPattern } from "./recipe-input.ts";
import type { RecipeInput } from "./recipe-input.ts";

const Exact = Decimal.clone({ precision: 50, rounding: Decimal.ROUND_HALF_UP });
export const nutrientKeys = ["energyKcal", "proteinG", "carbG", "fatG"] as const;

type NutrientKey = typeof nutrientKeys[number];

interface IngredientSource {
  readonly foodName: string;
  readonly dataRevision: number;
  readonly baseAmount: string | null;
  readonly baseUnit: string | null;
  readonly factorToBase: string | null;
  readonly nutrients: FoodNutrients;
  readonly tags: readonly string[];
  readonly tagDataComplete: boolean;
}

export interface CalculatedIngredient {
  foodId: string;
  displayName: string;
  amount: string;
  unit: string;
  normalizedQty: string | null;
  normalizedUnit: string | null;
  foodSnapshot: IngredientSource;
}

export interface RecipePreview {
  totals: FoodNutrients;
  perServing: FoodNutrients;
  ingredients: CalculatedIngredient[];
  issues: FieldIssue[];
  sourceToken: string;
  canPublish: boolean;
}

function readDecimal(value: string | null | undefined): Decimal | null {
  return value && decimalPattern.test(value) ? new Exact(value) : null;
}

function storageValue(value: Decimal | null): string | null {
  if (value === null) return null;
  const rounded = value.toDecimalPlaces(6);
  return rounded.lt("1000000000000") ? rounded.toFixed(6) : null;
}

export function hashJson(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export async function calculateRecipeNutrition(
  catalog: FoodReader<string, string>, userId: string, input: RecipeInput, trx?: Knex.Transaction,
): Promise<RecipePreview> {
  const issues: FieldIssue[] = [];
  const issue = (field: string, code: string, message: string) => issues.push({ field, code, message });
  if (!input.title) issue("title", "REQUIRED", "Nhập tên công thức trước khi công bố.");
  if (!input.servings) issue("servings", "REQUIRED", "Nhập số phần trước khi công bố.");
  if (!input.ingredients.length) issue("ingredients", "REQUIRED", "Thêm ít nhất một nguyên liệu.");

  const foods = new Map<string, FoodSnapshot<string> | null>();
  await Promise.all([...new Set(input.ingredients.map(({ foodId }) => foodId))].map(async (foodId) => {
    foods.set(foodId, await catalog.get(userId, foodId, trx));
  }));

  const sums: Record<NutrientKey, Decimal | null> = {
    energyKcal: null, proteinG: null, carbG: null, fatG: null,
  };
  if (input.ingredients.length) {
    for (const key of nutrientKeys) sums[key] = new Exact(0);
  }
  const ingredients: CalculatedIngredient[] = [];
  for (const [position, line] of input.ingredients.entries()) {
    const field = `ingredients[${position}]`;
    const food = foods.get(line.foodId);
    if (!food?.active) {
      issue(`${field}.foodId`, "FOOD_UNAVAILABLE", "Nguyên liệu không có sẵn hoặc không thuộc quyền truy cập.");
      for (const key of nutrientKeys) sums[key] = null;
      continue;
    }

    const baseAmount = readDecimal(food.baseAmount);
    const factorText = line.unit === food.baseUnit ? "1" : food.servings.find(({ unit }) => unit === line.unit)?.factorToBase;
    const factor = readDecimal(factorText);
    const converted = food.baseUnit && factor?.gt(0) ? new Exact(line.amount).times(factor) : null;
    const persistedQty = storageValue(converted);
    const normalizedQty = persistedQty === "0.000000" ? null : persistedQty;
    if (!normalizedQty) {
      issue(`${field}.unit`, converted ? "QUANTITY_OUT_OF_RANGE" : "MISSING_CONVERSION",
        converted ? "Lượng quy đổi nằm ngoài độ chính xác lưu trữ." : "Thiếu hệ số quy đổi cho đơn vị này.");
    }
    if (!baseAmount?.gt(0)) {
      issue(`${field}.foodId`, "MISSING_NUTRITION_BASIS", "Thực phẩm thiếu lượng tham chiếu dinh dưỡng.");
    }

    const availableNutrients: FoodNutrients = {
      energyKcal: food.nutrients.energyKcal, proteinG: food.nutrients.proteinG,
      carbG: food.nutrients.carbG, fatG: food.nutrients.fatG,
    };
    if (nutrientKeys.some((key) => readDecimal(availableNutrients[key]) === null)) {
      issue(`${field}.foodId`, "MISSING_NUTRIENTS", "Thực phẩm thiếu một hoặc nhiều giá trị dinh dưỡng.");
    }

    for (const key of nutrientKeys) {
      const sum = sums[key];
      const nutrient = readDecimal(availableNutrients[key]);
      sums[key] = sum && nutrient && converted && normalizedQty && baseAmount?.gt(0)
        ? sum.plus(converted.times(nutrient).dividedBy(baseAmount)) : null;
    }
    ingredients.push({
      foodId: line.foodId, displayName: line.displayName ?? food.name, amount: new Exact(line.amount).toFixed(6),
      unit: line.unit, normalizedQty, normalizedUnit: normalizedQty ? food.baseUnit : null,
      foodSnapshot: {
        foodName: food.name, dataRevision: food.dataRevision, baseAmount: food.baseAmount, baseUnit: food.baseUnit,
        factorToBase: factor?.toFixed(6) ?? null, nutrients: availableNutrients,
        tags: [...food.tags].sort(), tagDataComplete: food.tagDataComplete,
      },
    });
  }

  const totals = {} as Record<NutrientKey, string | null>;
  const perServing = {} as Record<NutrientKey, string | null>;
  for (const key of nutrientKeys) {
    const amount = sums[key];
    const each = amount && input.servings ? amount.dividedBy(input.servings) : null;
    totals[key] = storageValue(amount);
    perServing[key] = storageValue(each);
    if ((amount && totals[key] === null) || (each && perServing[key] === null)) {
      issue("ingredients", "NUTRITION_OUT_OF_RANGE", "Tổng dinh dưỡng vượt độ chính xác lưu trữ.");
    }
  }
  return {
    ingredients, totals, perServing, issues, canPublish: issues.length === 0,
    sourceToken: hashJson({
      title: input.title, servings: input.servings, instructions: input.instructions, mealTypes: input.mealTypes,
      inputIngredients: input.ingredients, ingredients,
    }),
  };
}
