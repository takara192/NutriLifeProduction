import { Decimal } from "decimal.js";
import { HttpError } from "../../http-error.ts";
import type { FoodNutrients } from "../recipes/food-reader.ts";
import { decimalPattern } from "../recipes/recipe-input.ts";
import { nutrientKeys } from "../recipes/recipe-nutrition.ts";
import type { PlanningRecipe, RecipeVersion } from "../recipes/recipe-repository.ts";
import type { PlanItemInput } from "./planning-input.ts";
import type { ActiveGoal, ConfirmedMealLine, MealType } from "./planning-readers.ts";

const Exact = Decimal.clone({ precision: 50, rounding: Decimal.ROUND_HALF_UP });
const fractions = { BREAKFAST: 25, LUNCH: 35, DINNER: 40 } as const;
export const mainMeals = ["BREAKFAST", "LUNCH", "DINNER"] as const;
const portionOptions = ["0.5", "1", "1.5", "2"] as const;
export type Goal = ActiveGoal<string, string>;
export type MealLine = ConfirmedMealLine<string, string, string>;

export interface PlannedDish extends PlanItemInput {
  recipeId: string;
  title: string;
  nutrients: FoodNutrients;
}
export interface StoredDish extends PlannedDish {
  id: string;
  fromRevision: number;
}
export interface DaySources {
  date: string;
  goal: Goal | null;
  meals: MealLine[];
}
export interface Warning {
  date: string;
  mealType?: MealType;
  code: string;
  message: string;
}

export function number(value: string | number) {
  return new Exact(value);
}

export function nutritionForPortions(perServing: FoodNutrients, portions: string): FoodNutrients {
  return {
    energyKcal: scale(perServing.energyKcal, portions), proteinG: scale(perServing.proteinG, portions),
    carbG: scale(perServing.carbG, portions), fatG: scale(perServing.fatG, portions),
  };
}

function scale(value: string | null, portions: string) {
  return value === null ? null : number(value).times(portions).toFixed(6);
}

export function boundedNutrition(values: FoodNutrients, field = "portions") {
  if (nutrientKeys.some((key) => values[key] !== null && !decimalPattern.test(values[key]!))) {
    throw new HttpError(422, "NUTRITION_OUT_OF_RANGE", "Dinh dưỡng vượt phạm vi lưu trữ.", {
      errors: [{ field, code: "NUTRITION_OUT_OF_RANGE", message: "Giảm số phần hoặc số món." }],
    });
  }
  return values;
}

export function dish(recipe: PlanningRecipe, slot: Pick<PlanItemInput, "date" | "mealType">, portions: string): PlannedDish {
  const normalized = number(portions).toFixed(6);
  return {
    date: slot.date, mealType: slot.mealType, recipeVersionId: recipe.id, portions: normalized,
    recipeId: recipe.recipeId, title: recipe.title!, nutrients: nutritionForPortions(recipe.preview.perServing, normalized),
  };
}

export function sumNutrition(items: readonly PlannedDish[]): FoodNutrients {
  const sum = (key: keyof FoodNutrients) => {
    let total = number(0);
    for (const { nutrients } of items) {
      const value = nutrients[key];
      if (value === null) return null;
      total = total.plus(value);
    }
    return total.toFixed(6);
  };
  return { energyKcal: sum("energyKcal"), proteinG: sum("proteinG"), carbG: sum("carbG"), fatG: sum("fatG") };
}

export function assertDayTotals(items: readonly PlannedDish[]) {
  for (const date of new Set(items.map((item) => item.date))) {
    boundedNutrition(sumNutrition(items.filter((item) => item.date === date)), "items");
  }
}

export function canonicalSources(date: string, goal: Goal | null, rows: readonly MealLine[]): DaySources {
  const distinct = new Map<string, MealLine>();
  for (const row of rows) {
    if (row.localDate !== date) continue;
    const previous = distinct.get(row.mealItemId);
    if (!previous || row.revision > previous.revision) distinct.set(row.mealItemId, row);
  }
  return {
    date, goal: goal && {
      goalVersionId: goal.goalVersionId, effectiveFrom: goal.effectiveFrom, energyKcal: goal.energyKcal,
      profileRevision: goal.profileRevision, avoidedFoodIds: [...new Set(goal.avoidedFoodIds)].sort(),
      avoidedTags: canonicalTags(goal.avoidedTags), preferences: canonicalTags(goal.preferences),
    },
    meals: [...distinct.values()].sort((a, b) => a.mealItemId.localeCompare(b.mealItemId)).map((row) => ({
      mealId: row.mealId, mealItemId: row.mealItemId, localDate: row.localDate, mealType: row.mealType,
      energyKcal: row.energyKcal, revision: row.revision,
      source: row.source && { planItemId: row.source.planItemId, planRevision: row.source.planRevision },
    })),
  };
}

function canonicalTags(tags: readonly string[]) {
  return [...new Set(tags.map((tag) => tag.trim().toUpperCase()).filter(Boolean))].sort();
}

function recipeTags(recipe: RecipeVersion): Set<string> {
  return new Set(canonicalTags(recipe.ingredients.flatMap(({ foodSnapshot }) => foodSnapshot.tags)));
}

export function eligibility(recipe: RecipeVersion, type: MealType, goal: Goal | null): string | null {
  if (recipe.state !== "ACTIVE" || !recipe.title || !recipe.preview.canPublish || !recipe.ingredients.length) return "RECIPE_UNAVAILABLE";
  if (recipe.mealTypes.length && !recipe.mealTypes.includes(type)) return "MEAL_TYPE_MISMATCH";
  if (recipe.ingredients.some((line) => !line.normalizedQty || !line.normalizedUnit)) return "RECIPE_UNAVAILABLE";
  if (!goal) return null;
  if (recipe.ingredients.some((line) => goal.avoidedFoodIds.includes(line.foodId))) return "AVOIDED_INGREDIENT";
  if (goal.avoidedTags.length) {
    const tags = recipeTags(recipe);
    if (goal.avoidedTags.some((tag) => tags.has(tag))) return "AVOIDED_INGREDIENT";
    if (recipe.ingredients.some((line) => !line.foodSnapshot.tagDataComplete)) return "UNVERIFIED_INGREDIENT";
  }
  return null;
}

export function targetKcal(goal: Goal | null): Decimal | null {
  const value = goal?.energyKcal;
  return value && decimalPattern.test(value) && number(value).gt(0) ? number(value) : null;
}

export function actualKcal(meals: readonly MealLine[]): Decimal | null {
  let total = number(0);
  for (const { energyKcal } of meals) {
    if (energyKcal === null || !decimalPattern.test(energyKcal)) return null;
    total = total.plus(energyKcal);
  }
  return total;
}

export function loggedIds(meals: readonly MealLine[]) {
  return new Set(meals.flatMap(({ source }) => source ? [source.planItemId] : []));
}

export function ambiguousSlots(meals: readonly MealLine[], items: readonly StoredDish[]) {
  return new Set(meals.filter((meal) => !meal.source && items.filter((item) => item.mealType === meal.mealType).length > 1)
    .map(({ mealType }) => mealType));
}

export function calendarDays(sources: readonly DaySources[], items: readonly (PlannedDish | StoredDish)[]) {
  return sources.map(({ date, goal, meals }) => {
    const dayItems = items.filter((item) => item.date === date);
    const planned = sumNutrition(dayItems);
    const logged = loggedIds(meals);
    const actual = actualKcal(meals);
    const target = targetKcal(goal);
    const unlogged = sumNutrition(dayItems.filter((item) => !("id" in item) || !logged.has(item.id))).energyKcal;
    const projected = actual && unlogged !== null && !ambiguousSlots(
      meals, dayItems.filter((item): item is StoredDish => "id" in item),
    ).size ? actual.plus(unlogged) : null;
    return {
      date, targetKcal: target?.toFixed(6) ?? null, goalVersionId: goal?.goalVersionId ?? null,
      planned, actualKcal: actual?.toFixed(6) ?? null, projectedKcal: projected?.toFixed(6) ?? null,
      differenceKcal: target && projected ? projected.minus(target).toFixed(6) : null,
    };
  });
}

export function remainingEnergy(day: DaySources, kept: readonly StoredDish[], current: readonly StoredDish[]) {
  const target = targetKcal(day.goal);
  const actual = actualKcal(day.meals);
  if (!target) return { code: "MISSING_GOAL" } as const;
  if (actual === null) return { code: "UNKNOWN_ACTUAL" } as const;
  if (ambiguousSlots(day.meals, current).size) return { code: "AMBIGUOUS_MEAL" } as const;
  const logged = loggedIds(day.meals);
  const keeping = sumNutrition(kept.filter((item) => !logged.has(item.id))).energyKcal;
  if (keeping === null) return { code: "UNKNOWN_PLANNED" } as const;
  const remaining = target.minus(actual).minus(keeping);
  if (remaining.lte(0)) return { code: "NO_ENERGY_LEFT" } as const;
  return { target, remaining };
}

const warningMessages = {
  MISSING_GOAL: "Chưa có mục tiêu năng lượng cho ngày này. Bạn có thể chọn món thủ công.",
  UNKNOWN_PLANNED: "Món dự kiến còn giữ thiếu năng lượng. Chưa thể tính gợi ý.",
  UNKNOWN_ACTUAL: "Nhật ký thiếu năng lượng của món đã ghi. Chưa thể tính gợi ý.",
  AMBIGUOUS_MEAL: "Nhật ký thiếu liên kết từng món trong bữa có nhiều mục. Hãy đối chiếu nhật ký trước khi dùng gợi ý.",
  NO_ENERGY_LEFT: "Ngân sách còn lại không dương. Bạn vẫn có thể điều chỉnh thủ công.",
  NO_CANDIDATES: "Không có công thức phù hợp với bữa và các thành phần cần tránh.",
  MEAL_RECORDED: "Bữa này đã có món trong nhật ký nên không được tự động điền.",
  SLOT_ALREADY_PLANNED: "Bữa đã có món. Bạn có thể gợi ý thay từng món hoặc thêm món thủ công.",
  PLAN_ITEM_LOGGED: "Món đã được ghi vào nhật ký.",
  WEEK_ALREADY_EXISTS: "Tuần này đã có thực đơn. Hãy gợi ý cho từng món hoặc bữa còn trống.",
  AI_UNAVAILABLE: "AI cục bộ chưa phản hồi hợp lệ. Gợi ý đang được chọn bằng thuật toán.",
} as const;

export function warning(date: string, code: keyof typeof warningMessages, mealType?: MealType): Warning {
  return { date, code, message: warningMessages[code], ...(mealType && { mealType }) };
}

export interface RankedDish {
  recipe: PlanningRecipe;
  item: PlannedDish;
  score: Decimal;
}

function compareRanked(usage: ReadonlyMap<string, number>) {
  return (a: RankedDish, b: RankedDish) => a.score.comparedTo(b.score)
    || (usage.get(a.recipe.id) ?? 0) - (usage.get(b.recipe.id) ?? 0)
    || a.recipe.id.localeCompare(b.recipe.id) || number(a.item.portions).comparedTo(b.item.portions);
}

export function rankRecipes(
  recipes: readonly PlanningRecipe[], day: DaySources, type: MealType,
  budget: Decimal, target: Decimal, usage: ReadonlyMap<string, number>, exclude?: PlanItemInput | null, limit = 5,
): RankedDish[] {
  const preferences = day.goal?.preferences ?? [];
  return recipes.flatMap((recipe) => {
    if (eligibility(recipe, type, day.goal)) return [];
    const tags = recipeTags(recipe);
    const penalty = preferences.length && !preferences.some((tag) => tags.has(tag)) ? "0.1" : "0";
    return portionOptions.flatMap((portions) => {
      const item = dish(recipe, { date: day.date, mealType: type }, portions);
      if (recipe.id === exclude?.recipeVersionId && number(portions).eq(exclude.portions)) return [];
      if (nutrientKeys.some((key) => !decimalPattern.test(item.nutrients[key] ?? ""))) return [];
      const score = number(item.nutrients.energyKcal!).minus(budget).abs().dividedBy(Exact.max(target, 1)).plus(penalty);
      return [{ recipe, item, score }];
    });
  }).sort(compareRanked(usage)).slice(0, limit);
}

/** Candidate set size per main-meal slot for week suggestions (distinct recipes, best portion each). */
export const weekCandidateLimit = 4;

export interface SlotCandidates {
  date: string;
  mealType: MealType;
  budgetKcal: string;
  candidates: RankedDish[];
}

/**
 * Deterministic hard-constraint step: every candidate passed eligibility and has complete, bounded nutrition.
 * The same inputs always give the same slots, so confirmation can recompute and check membership.
 */
export function weekCandidates(days: readonly DaySources[], recipes: readonly PlanningRecipe[]) {
  const slots: SlotCandidates[] = [];
  const warnings: Warning[] = [];
  for (const day of days) {
    const budget = remainingEnergy(day, [], []);
    if (budget.code) {
      warnings.push(warning(day.date, budget.code));
      continue;
    }
    const recorded = new Set(day.meals.map(({ mealType }) => mealType));
    const openMeals = mainMeals.filter((type) => !recorded.has(type));
    const sum = openMeals.reduce((total, type) => total + fractions[type], 0);
    for (const type of mainMeals) {
      if (recorded.has(type)) {
        warnings.push(warning(day.date, "MEAL_RECORDED", type));
        continue;
      }
      const mealBudget = budget.remaining.times(fractions[type]).dividedBy(sum);
      const seen = new Set<string>();
      const candidates = rankRecipes(recipes, day, type, mealBudget, budget.target, new Map(), null, Infinity)
        .filter(({ recipe }) => !seen.has(recipe.id) && seen.add(recipe.id)).slice(0, weekCandidateLimit);
      if (!candidates.length) {
        warnings.push(warning(day.date, "NO_CANDIDATES", type));
        continue;
      }
      slots.push({ date: day.date, mealType: type, budgetKcal: mealBudget.toFixed(6), candidates });
    }
  }
  return { slots, warnings };
}

/** Rule-based choice inside each slot: lowest score, then least used in the week so far. */
export function pickByRule(slots: readonly SlotCandidates[]) {
  const usage = new Map<string, number>();
  return slots.map((slot) => {
    const best = [...slot.candidates].sort(compareRanked(usage))[0];
    usage.set(best.recipe.id, (usage.get(best.recipe.id) ?? 0) + 1);
    return best.item;
  });
}

export function matchesSlotCandidates(items: readonly PlanItemInput[], slots: readonly SlotCandidates[]) {
  if (items.length !== slots.length) return false;
  const used = new Set<SlotCandidates>();
  return items.every((item) => {
    const slot = slots.find((candidate) => candidate.date === item.date && candidate.mealType === item.mealType);
    if (!slot || used.has(slot)) return false;
    used.add(slot);
    return slot.candidates.some(({ item: candidate }) => candidate.recipeVersionId === item.recipeVersionId
      && number(candidate.portions).eq(item.portions));
  });
}

export function generateWeek(days: readonly DaySources[], recipes: readonly PlanningRecipe[]) {
  const { slots, warnings } = weekCandidates(days, recipes);
  return { items: pickByRule(slots), warnings, slots };
}

export function ingredientDelta(
  previous: { recipe: RecipeVersion; portions: string } | null,
  next: { recipe: RecipeVersion; portions: string },
) {
  const groups = new Map<string, { foodId: string; name: string; unit: string; amount: Decimal }>();
  function add(source: typeof next, sign: number) {
    for (const line of source.recipe.ingredients) {
      if (!line.normalizedQty || !line.normalizedUnit || !source.recipe.servings) continue;
      const key = JSON.stringify([line.foodId, line.normalizedUnit]);
      const record = groups.get(key) ?? {
        foodId: line.foodId, name: line.displayName, unit: line.normalizedUnit, amount: number(0),
      };
      record.amount = record.amount.plus(number(line.normalizedQty).times(source.portions).dividedBy(source.recipe.servings).times(sign));
      groups.set(key, record);
    }
  }
  if (previous) add(previous, -1);
  add(next, 1);
  return [...groups.values()].flatMap(({ amount, ...group }) => {
    const delta = amount.toFixed(6);
    return number(delta).isZero() ? [] : [{ ...group, delta }];
  });
}
