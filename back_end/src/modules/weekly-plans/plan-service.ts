import type { Knex } from "knex";
import { HttpError, notFound } from "../../http-error.ts";
import { hashJson } from "../recipes/recipe-nutrition.ts";
import type { PlanningRecipe, RecipeRepository } from "../recipes/recipe-repository.ts";
import { localToday, maxPlanItems, normalizedWeek } from "./planning-input.ts";
import type { AddItemInput, ChangeItemInput, CreatePlanInput, PlanItemInput, SuggestionInput } from "./planning-input.ts";
import type { GoalReader, MealReader, MealType } from "./planning-readers.ts";
import { requireRevision } from "./plan-repository.ts";
import type { Plan, PlanRepository } from "./plan-repository.ts";
import { chooseWeek, rankSlot } from "./menu-ai.ts";
import type { AiContext, JsonModel } from "./menu-ai.ts";
import {
  assertDayTotals, boundedNutrition, calendarDays, canonicalSources, dish, eligibility, generateWeek, ingredientDelta,
  loggedIds, matchesSlotCandidates, number, rankRecipes, remainingEnergy, warning,
} from "./planning-rules.ts";
import type { DaySources, PlannedDish, StoredDish } from "./planning-rules.ts";

export type PlanGoalReader = GoalReader<string, string, string>;
export type PlanMealReader = MealReader<string, string, string, string>;
export interface PlanReadResult {
  plan: Plan | null;
  weekStart: string;
  /** Requested snapshot revision, or current revision when no revision was requested. */
  revision: number | null;
  items: (StoredDish & { logged: boolean })[];
  days: ReturnType<typeof calendarDays>;
  historical: boolean;
}
type Slot = Pick<PlanItemInput, "date" | "mealType">;

function itemResponse(planItemId: string, planRevision: number, changed = true) {
  return { planItemId, planRevision, ...(changed && { shoppingListState: "refresh_required" as const }) };
}

export interface MealDraftSource {
  planItemId: string;
  planRevision: number;
  recipeVersionId: string;
  title: string;
  date: string;
  mealType: MealType;
  portions: string;
  recipeServings: string;
  ingredients: PlanningRecipe["ingredients"];
  nutrientsPerServing: PlannedDish["nutrients"];
  nutrients: PlannedDish["nutrients"];
}

export interface MealDraftWriter {
  createFromPlan(userId: string, command: { requestId: string; planItemId: string; expectedPlanRevision: number },
    readSource: (trx?: Knex.Transaction) => Promise<MealDraftSource>): Promise<{ draftId: string; url?: string }>;
}

function requireDate(date: string, week: readonly string[], field = "date") {
  if (!week.includes(date)) {
    throw new HttpError(422, "DATE_OUTSIDE_WEEK", "Ngày của món phải nằm trong tuần đang chọn.", {
      errors: [{ field, code: "DATE_OUTSIDE_WEEK", message: "Chọn một ngày từ thứ Hai đến Chủ nhật của tuần này." }],
    });
  }
}

function requireUnlogged(item: StoredDish, sources: DaySources) {
  if (loggedIds(sources.meals).has(item.id)) {
    throw new HttpError(409, "PLAN_ITEM_LOGGED", "Món đã được ghi vào nhật ký. Hãy điều chỉnh các món còn lại.");
  }
}

function canonicalInput(item: PlanItemInput): PlanItemInput {
  return { date: item.date, mealType: item.mealType, recipeVersionId: item.recipeVersionId, portions: number(item.portions).toFixed(6) };
}

function sameChoice(a: PlanItemInput, b: PlanItemInput) {
  return a.recipeVersionId === b.recipeVersionId && number(a.portions).eq(b.portions)
    && a.date === b.date && a.mealType === b.mealType;
}

/** Only anonymous planning data reaches the model: tags and recipe titles, never user IDs or meal logs. */
function aiContext(days: readonly DaySources[], recipes: readonly PlanningRecipe[]): AiContext {
  const union = (pick: (day: DaySources) => readonly string[]) => [...new Set(days.flatMap(pick))].sort();
  return {
    preferences: union((day) => day.goal?.preferences ?? []),
    avoidedTags: union((day) => day.goal?.avoidedTags ?? []),
    existingTitles: recipes.flatMap(({ title }) => title ? [title] : []),
  };
}

function verifySuggestion(received: string, actual: string, validChoice: boolean) {
  if (received !== actual || !validChoice) {
    throw new HttpError(409, "SUGGESTION_STALE", "Gợi ý không còn khớp với dữ liệu hiện tại. Hãy xem lại gợi ý.");
  }
}

export class PlanService {
  private readonly plans: PlanRepository;
  private readonly recipes: RecipeRepository;
  private readonly goals: PlanGoalReader;
  private readonly meals: PlanMealReader;
  private readonly ai: JsonModel | null;

  constructor(
    plans: PlanRepository, recipes: RecipeRepository, goals: PlanGoalReader, meals: PlanMealReader, ai: JsonModel | null = null,
  ) {
    this.plans = plans;
    this.recipes = recipes;
    this.goals = goals;
    this.meals = meals;
    this.ai = ai;
  }

  private async day(userId: string, date: string, trx?: Knex.Transaction): Promise<DaySources> {
    // Transactional adapters use the supplied connection, in the same order as other plan writes.
    const goal = await this.goals.activeAt(userId, date, trx);
    const meals = await this.meals.readConfirmed(userId, date, trx);
    return canonicalSources(date, goal, meals);
  }

  private async days(userId: string, dates: readonly string[], trx?: Knex.Transaction) {
    if (!trx) return Promise.all(dates.map((date) => this.day(userId, date)));
    const days: DaySources[] = [];
    for (const date of dates) days.push(await this.day(userId, date, trx));
    return days;
  }

  private async requirePlan(userId: string, id: string, trx?: Knex.Transaction, write = false) {
    const plan = await this.plans.findPlan(userId, { id }, trx, write);
    if (!plan) throw notFound();
    return plan;
  }

  async readPlan(userId: string, week?: string, revision?: number): Promise<PlanReadResult> {
    const anchor = week ?? localToday(await this.goals.timezoneFor?.(userId) ?? "Asia/Ho_Chi_Minh");
    const dates = normalizedWeek(anchor);
    const snapshot = await this.plans.transaction(async (trx) => {
      const plan = await this.plans.findPlan(userId, { weekStart: dates[0] }, trx);
      if (revision !== undefined && (!plan || revision > plan.revision)) throw notFound();
      const items = plan ? await this.plans.readItems(trx, plan, revision) : [];
      return { plan, items };
    });
    const days = await this.days(userId, dates);
    const historical = revision !== undefined && revision !== snapshot.plan?.revision;
    return {
      plan: snapshot.plan, weekStart: dates[0], revision: revision ?? snapshot.plan?.revision ?? null,
      items: snapshot.items.map((item) => ({
        ...item, logged: loggedIds(days.find((day) => day.date === item.date)!.meals).has(item.id),
      })),
      days: calendarDays(days, snapshot.items),
      historical,
    };
  }

  async options(userId: string, slot: Slot, q: string, page: number) {
    const [goal, recipes] = await Promise.all([this.goals.activeAt(userId, slot.date), this.recipes.listPublishedForPlanning(userId)]);
    const sources = canonicalSources(slot.date, goal, []);
    const query = q.toLocaleLowerCase("vi-VN");
    const matching = recipes.filter((recipe) => !eligibility(recipe, slot.mealType, sources.goal)
      && recipe.title!.toLocaleLowerCase("vi-VN").includes(query))
      .sort((a, b) => a.title!.localeCompare(b.title!, "vi") || a.id.localeCompare(b.id));
    const pageSize = 20;
    return {
      page, pageSize, total: matching.length,
      items: matching.slice((page - 1) * pageSize, page * pageSize).map((recipe) => ({
        recipeVersionId: recipe.id, recipeId: recipe.recipeId, title: recipe.title!, perServing: recipe.preview.perServing,
      })),
    };
  }

  async previewWeek(userId: string, weekStart: string, items?: PlanItemInput[]) {
    const weeks = normalizedWeek(weekStart);
    const [days, recipes] = await Promise.all([
      this.days(userId, weeks), this.recipes.listPublishedForPlanning(userId, undefined, items?.map(({ recipeVersionId }) => recipeVersionId)),
    ]);
    if (items !== undefined) {
      const prepared = this.prepareWeek(items, days, recipes);
      const mainSlots = new Set(prepared.filter(({ mealType }) => mealType !== "SNACK").map(({ date, mealType }) => `${date}/${mealType}`));
      return { weekStart: weeks[0], items: prepared, days: calendarDays(days, prepared), warnings: [], partial: mainSlots.size < 21 };
    }
    const plan = await this.plans.findPlan(userId, { weekStart: weeks[0] });
    if (plan) {
      return { weekStart: weeks[0], items: [], days: calendarDays(days, []), partial: true,
        warnings: [warning(weeks[0], "WEEK_ALREADY_EXISTS")] };
    }
    const generated = this.generated(userId, days, recipes);
    const choice = await chooseWeek(this.ai, generated.slots, generated.items, aiContext(days, recipes));
    assertDayTotals(choice.items);
    return {
      weekStart: weeks[0], items: choice.items, days: calendarDays(days, choice.items),
      warnings: [...generated.warnings, ...choice.ai.status === "UNAVAILABLE" ? [warning(weeks[0], "AI_UNAVAILABLE")] : []],
      sourceToken: generated.sourceToken, partial: choice.items.length < 21, ideas: choice.ideas, ai: choice.ai,
    };
  }

  /** Deterministic candidate slots; confirmation recomputes them without calling the model. */
  private generated(userId: string, days: DaySources[], recipes: PlanningRecipe[]) {
    const result = generateWeek(days, recipes);
    assertDayTotals(result.items);
    return { ...result, sourceToken: hashJson({ type: "WEEK", userId, days, versions: recipes.map(({ id }) => id).sort() }) };
  }

  private prepareItem(input: PlanItemInput, day: DaySources, recipe: PlanningRecipe | undefined, field = "recipeVersionId") {
    if (!recipe) throw notFound();
    const problem = eligibility(recipe, input.mealType, day.goal);
    if (problem) {
      const message = problem === "AVOIDED_INGREDIENT" ? "Công thức chứa thành phần cần tránh."
        : problem === "UNVERIFIED_INGREDIENT" ? "Thiếu nhãn nguyên liệu để kiểm tra thành phần cần tránh."
          : problem === "MEAL_TYPE_MISMATCH" ? "Công thức không phù hợp với loại bữa này." : "Công thức chưa thể dùng.";
      throw new HttpError(422, problem, message, { errors: [{ field, code: problem, message }] });
    }
    const result = dish(recipe, input, input.portions);
    boundedNutrition(result.nutrients, field.replace("recipeVersionId", "portions"));
    return result;
  }

  private prepareWeek(items: PlanItemInput[], days: DaySources[], recipes: PlanningRecipe[]) {
    const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]));
    const result = items.map((item, index) => {
      const sources = days.find((day) => day.date === item.date);
      if (!sources) requireDate(item.date, days.map(({ date }) => date), `items[${index}].date`);
      return this.prepareItem(item, sources!, byId.get(item.recipeVersionId), `items[${index}].recipeVersionId`);
    });
    assertDayTotals(result);
    return result;
  }

  async create(userId: string, input: CreatePlanInput) {
    const dates = normalizedWeek(input.weekStart);
    const items = input.items.map(canonicalInput);
    const request = {
      userId, operation: "CREATE_WEEK" as const, requestId: input.requestId,
      payloadHash: hashJson({ weekStart: dates[0], items, sourceToken: input.sourceToken }),
    };
    return this.plans.transaction(async (trx) => {
      type Result = { plan: Plan; items: StoredDish[]; days: ReturnType<typeof calendarDays> };
      const previous = await this.plans.replay<Result>(trx, request);
      if (previous) return previous;
      const existing = await this.plans.findPlan(userId, { weekStart: dates[0] }, trx, true);
      if (existing) throw new HttpError(409, "WEEK_ALREADY_EXISTS", "Tuần này đã có thực đơn.", { currentRevision: existing.revision });
      const days = await this.days(userId, dates, trx);
      const recipes = await this.recipes.listPublishedForPlanning(
        userId, trx, input.sourceToken ? undefined : items.map(({ recipeVersionId }) => recipeVersionId),
      );
      if (input.sourceToken) {
        const preview = this.generated(userId, days, recipes);
        verifySuggestion(input.sourceToken, preview.sourceToken, matchesSlotCandidates(items, preview.slots));
      }
      const result = await this.plans.create(trx, userId, dates[0], this.prepareWeek(items, days, recipes));
      const response = { ...result, days: calendarDays(days, result.items) };
      await this.plans.saveResponse(trx, request, response);
      return response;
    });
  }

  private async previewAdjustment(
    userId: string, plan: Plan, items: StoredDish[], slot: Slot, old: StoredDish | null,
    sources: DaySources, trx?: Knex.Transaction,
  ) {
    const recipes = await this.recipes.listPublishedForPlanning(userId, trx);
    const dayItems = items.filter((item) => item.date === slot.date);
    const kept = dayItems.filter((item) => item.id !== old?.id);
    const day = calendarDays([sources], dayItems)[0];
    const energy = remainingEnergy(sources, kept, dayItems);
    const code = old && loggedIds(sources.meals).has(old.id) ? "PLAN_ITEM_LOGGED"
      : !old && sources.meals.some((meal) => meal.mealType === slot.mealType) ? "MEAL_RECORDED"
        : !old && dayItems.some((item) => item.mealType === slot.mealType) ? "SLOT_ALREADY_PLANNED" : energy.code;
    const sourceToken = hashJson({
      type: "ADJUSTMENT", userId, planId: plan.id, revision: plan.revision, slot: { date: slot.date, mealType: slot.mealType },
      oldId: old?.id ?? null, sources, versions: recipes.map(({ id }) => id).sort(),
    });
    const previous = old ? { recipe: await this.recipes.getVersion(userId, old.recipeId, old.recipeVersionId, trx), portions: old.portions } : null;
    const usage = new Map<string, number>();
    for (const item of items) {
      if (item.id !== old?.id) usage.set(item.recipeVersionId, (usage.get(item.recipeVersionId) ?? 0) + 1);
    }
    const ranked = code || energy.code ? [] : rankRecipes(
      recipes, sources, slot.mealType, energy.remaining, energy.target, usage, old,
    );
    const candidates = ranked.map(({ recipe, item, score }) => {
      const totals = calendarDays([sources], [...kept, item])[0];
      const before = day.projectedKcal;
      const after = totals.projectedKcal;
      return {
        ...item, score: score.toFixed(6), projectedKcal: after, differenceKcal: totals.differenceKcal,
        changeKcal: before && after ? number(after).minus(before).toFixed(6) : null,
        ingredients: ingredientDelta(previous, { recipe, portions: item.portions }),
      };
    });
    return {
      expectedPlanRevision: plan.revision, sourceToken, day, remainingKcal: energy.remaining?.toFixed(6) ?? null,
      candidates, warnings: candidates.length ? [] : [warning(slot.date, code ?? "NO_CANDIDATES", slot.mealType)],
      ranked, recipes, sources,
    };
  }

  async suggestions(userId: string, planId: string, input: SuggestionInput) {
    const snapshot = await this.plans.transaction(async (trx) => {
      const plan = await this.requirePlan(userId, planId, trx);
      requireRevision(plan, input.expectedPlanRevision);
      return { plan, items: await this.plans.readItems(trx, plan) };
    });
    const old = "planItemId" in input ? snapshot.items.find((item) => item.id === input.planItemId) : null;
    if (old === undefined) throw notFound();
    const slot = old ?? ("date" in input ? input : undefined)!;
    requireDate(slot.date, normalizedWeek(snapshot.plan.weekStart));
    const { ranked, recipes, sources, ...preview } = await this.previewAdjustment(
      userId, snapshot.plan, snapshot.items, slot, old, await this.day(userId, slot.date),
    );
    const ranking = await rankSlot(this.ai, { ...slot, budgetKcal: preview.remainingKcal }, ranked, aiContext([sources], recipes));
    return {
      ...preview,
      candidates: ranking.order.map(({ index, selection }) => ({ ...preview.candidates[index], ...selection })),
      warnings: [...preview.warnings, ...ranking.ai.status === "UNAVAILABLE" ? [warning(slot.date, "AI_UNAVAILABLE", slot.mealType)] : []],
      ideas: ranking.ideas, ai: ranking.ai,
    };
  }

  async add(userId: string, planId: string, input: AddItemInput) {
    const item = canonicalInput(input);
    const request = {
      userId, operation: "ADD_ITEM" as const, requestId: input.requestId,
      payloadHash: hashJson({ planId, item, revision: input.expectedPlanRevision, sourceToken: input.sourceToken }),
    };
    return this.plans.transaction(async (trx) => {
      const replay = await this.plans.replay<ReturnType<typeof itemResponse>>(trx, request);
      if (replay) return replay;
      const plan = await this.requirePlan(userId, planId, trx, true);
      requireRevision(plan, input.expectedPlanRevision);
      requireDate(item.date, normalizedWeek(plan.weekStart));
      const items = await this.plans.readItems(trx, plan);
      if (items.length >= maxPlanItems) throw new HttpError(422, "PLAN_ITEM_LIMIT", "Một tuần có thể lưu tối đa 200 món.");
      const sources = await this.day(userId, item.date, trx);
      if (input.sourceToken) {
        const preview = await this.previewAdjustment(userId, plan, items, item, null, sources, trx);
        verifySuggestion(input.sourceToken, preview.sourceToken, preview.candidates.some((candidate) => sameChoice(candidate, item)));
      }
      const [recipe] = await this.recipes.listPublishedForPlanning(userId, trx, [item.recipeVersionId]);
      const next = this.prepareItem(item, sources, recipe);
      assertDayTotals([...items, next]);
      const stored = await this.plans.add(trx, plan, next);
      const response = itemResponse(stored.id, stored.fromRevision);
      await this.plans.saveResponse(trx, request, response);
      return response;
    });
  }

  async change(userId: string, itemId: string, expected: number, input?: ChangeItemInput) {
    const planId = await this.plans.planIdForItem(userId, itemId);
    return this.plans.transaction(async (trx) => {
      const plan = await this.requirePlan(userId, planId, trx, true);
      requireRevision(plan, expected);
      const items = await this.plans.readItems(trx, plan);
      const previous = items.find((item) => item.id === itemId);
      if (!previous) throw notFound();
      const sources = await this.day(userId, previous.date, trx);
      if (input && input.sourceToken) {
        const preview = await this.previewAdjustment(userId, plan, items, previous, previous, sources, trx);
        const { date, mealType } = previous;
        verifySuggestion(input.sourceToken, preview.sourceToken,
          preview.candidates.some((candidate) => sameChoice(candidate, { ...input, date, mealType })));
      }
      requireUnlogged(previous, sources);
      let next: PlannedDish | null = null;
      if (input) {
        const item = canonicalInput({ ...input, date: previous.date, mealType: previous.mealType });
        if (sameChoice(previous, item)) return itemResponse(itemId, plan.revision, false);
        // Portion-only edits may keep an already pinned version after a new version is published.
        const recipe = item.recipeVersionId === previous.recipeVersionId
          ? { ...await this.recipes.getVersion(userId, previous.recipeId, previous.recipeVersionId, trx), recipeId: previous.recipeId }
          : (await this.recipes.listPublishedForPlanning(userId, trx, [item.recipeVersionId]))[0];
        next = this.prepareItem(item, sources, recipe);
        assertDayTotals([...items.filter((item) => item.id !== itemId), next]);
      }
      return itemResponse(itemId, await this.plans.change(trx, plan, previous, next));
    });
  }

  async readForDraft(userId: string, itemId: string, revision: number, transaction?: Knex.Transaction): Promise<MealDraftSource> {
    const planId = await this.plans.planIdForItem(userId, itemId, transaction);
    const read = async (trx: Knex.Transaction) => {
      const plan = await this.requirePlan(userId, planId, trx, Boolean(transaction));
      requireRevision(plan, revision);
      const item = (await this.plans.readItems(trx, plan)).find((row) => row.id === itemId);
      if (!item) throw notFound();
      const { ingredients, servings, preview } = await this.recipes.getVersion(userId, item.recipeId, item.recipeVersionId, trx);
      return {
        planItemId: item.id, planRevision: plan.revision, recipeVersionId: item.recipeVersionId,
        title: item.title, date: item.date, mealType: item.mealType, portions: item.portions,
        nutrients: item.nutrients, nutrientsPerServing: preview.perServing, recipeServings: servings!, ingredients,
      };
    };
    return transaction ? read(transaction) : this.plans.transaction(read);
  }
}
