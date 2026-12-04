import { randomUUID } from "node:crypto";
import { Decimal } from "decimal.js";
import type { Router } from "express";
import type { Knex } from "knex";
import { z } from "zod";
import { HttpError, notFound } from "../http-error.ts";
import { uuid, validate } from "../modules/recipes/recipe-input.ts";
import type { MealDraftSource, MealDraftWriter } from "../modules/weekly-plans/plan-service.ts";
import type { MemberCReaders } from "./member-c.ts";

const draftTable = "nutrimate_plan_meal_drafts";
const linkTable = "nutrimate_plan_meal_links";
const mealTypeNames = { BREAKFAST: "Bữa sáng", LUNCH: "Bữa trưa", DINNER: "Bữa tối", SNACK: "Bữa phụ" };
const portionsInput = z.strictObject({ portions: z.string().regex(/^\d{1,3}(\.\d{1,6})?$/).refine((value) => Number(value) > 0 && Number(value) <= 100) });
type Draft = { id: string; owner_id: string; request_id: string; plan_item_id: string; plan_revision: number; snapshot: string; confirmed_portions: string | null; meal_id: string | null };
const draftUrl = (id: string) => `/nutrition/plan-drafts/${id}`;

export function nutritionFoodUuid(value: number | string) {
  const hex = BigInt(value).toString(16).padStart(16, "0");
  return `6e6d${hex.slice(0, 4)}-4246-4000-8000-${hex.slice(4)}`;
}

export function nutritionFoodId(uuid: string) {
  const match = /^6e6d([0-9a-f]{4})-4246-4000-8000-([0-9a-f]{12})$/.exec(uuid);
  return match ? BigInt("0x" + match[1] + match[2]).toString() : null;
}

export function planMealDraftWriter(database: Knex): MealDraftWriter {
  return {
    async createFromPlan(owner, command, loadSource) {
      return database.transaction(async (trx) => {
        const existing = await trx<Draft>(draftTable).where({ owner_id: owner, request_id: command.requestId }).first();
        if (!existing) {
          const source = await loadSource(trx);
          await trx<Draft>(draftTable).insert({ id: randomUUID(), owner_id: owner, request_id: command.requestId,
            plan_item_id: source.planItemId, plan_revision: source.planRevision, snapshot: JSON.stringify(source) }).onConflict(["owner_id", "request_id"]).ignore();
        }
        const saved = existing ?? await trx<Draft>(draftTable).where({ owner_id: owner, request_id: command.requestId }).first();
        if (!saved || saved.plan_item_id !== command.planItemId || saved.plan_revision !== command.expectedPlanRevision)
          throw new HttpError(409, "DRAFT_REQUEST_CONFLICT", "Mã yêu cầu đã dùng cho một mục hoặc phiên bản khác.");
        return { draftId: saved.id, url: draftUrl(saved.id) };
      });
    },
  };
}

function confirmedDraft(draft: Draft, portions: string) {
  if (!draft.meal_id) return null;
  if (draft.confirmed_portions === null || !new Decimal(draft.confirmed_portions).eq(portions))
    throw new HttpError(409, "DRAFT_ALREADY_CONFIRMED", "Bản nháp đã được ghi với khẩu phần khác.");
  return { mealId: draft.meal_id };
}

function toDiaryItem(ingredient: MealDraftSource["ingredients"][number], multiplier: Decimal, mealId: string) {
  const food = nutritionFoodId(ingredient.foodId);
  const basis = ingredient.foodSnapshot.baseAmount;
  if (!food || !basis || !ingredient.normalizedQty || ingredient.normalizedUnit !== "g")
    throw new HttpError(422, "UNSUPPORTED_PLAN_INGREDIENT", "Mục thực đơn có nguyên liệu chưa thể quy đổi sang nhật ký.");
  const amount = new Decimal(ingredient.normalizedQty).times(multiplier);
  const grams = amount.toDecimalPlaces(1);
  if (grams.lt(0.1) || grams.gt(10000)) throw new HttpError(422, "MEAL_QUANTITY_OUT_OF_RANGE", "Khối lượng từng món cần nằm trong khoảng 0,1 đến 10.000 g.");
  const scaled = (nutrient: string | null) => {
    if (nutrient === null) throw new HttpError(422, "MISSING_NUTRIENTS", "Nguồn thực đơn thiếu dữ liệu dinh dưỡng.");
    return amount.times(nutrient).div(basis).toFixed(1);
  };
  const nutrients = ingredient.foodSnapshot.nutrients;
  return { id: randomUUID(), meal_id: mealId, food_id: food, food_name: ingredient.foodSnapshot.foodName,
    grams: grams.toFixed(1), calories: scaled(nutrients.energyKcal), protein: scaled(nutrients.proteinG),
    carbs: scaled(nutrients.carbG), fat: scaled(nutrients.fatG) };
}

export function mountPlanMeals(router: Router, database: Knex, readers: MemberCReaders) {
  router.get("/nutrition-plan-drafts/:id", async (request, response) => {
    const draft = await database<Draft>(draftTable).where({ id: validate(uuid, request.params.id), owner_id: request.auth!.userId }).first();
    if (!draft) throw notFound();
    const source = JSON.parse(draft.snapshot) as MealDraftSource;
    response.json({ id: draft.id, title: source.title, date: source.date, mealType: mealTypeNames[source.mealType],
      portions: draft.confirmed_portions ?? source.portions, energyPerPortion: source.nutrientsPerServing.energyKcal,
      ingredients: source.ingredients.map(({ displayName }) => displayName), confirmed: Boolean(draft.meal_id) });
  });

  router.post("/nutrition-plan-drafts/:id/confirm", async (request, response) => {
    const id = validate(uuid, request.params.id);
    const { portions } = validate(portionsInput, request.body);
    const owner = request.auth!.userId;
    const findDraft = (connection: Knex) => connection<Draft>(draftTable).where({ id, owner_id: owner });
    const current = await findDraft(database).first();
    if (!current) throw notFound();
    const result = confirmedDraft(current, portions) ?? await database.transaction(async (trx) => {
      // The C plan lock is acquired before the draft and B journal rows.
      let source: MealDraftSource;
      try { source = await readers.readForDraft(owner, current.plan_item_id, current.plan_revision, trx); }
      catch (error) {
        const resolved = await findDraft(trx).forUpdate().first();
        const replay = resolved && confirmedDraft(resolved, portions);
        if (replay) return replay;
        throw error;
      }
      const draft = await findDraft(trx).forUpdate().first();
      if (!draft) throw notFound();
      const replay = confirmedDraft(draft, portions);
      if (replay) return replay;
      const linked = await trx<{ meal_id: string }>(linkTable).where("plan_item_id", source.planItemId).first();
      if (linked) {
        if (await trx("meals").where({ id: linked.meal_id, owner_id: owner }).forUpdate().first())
          throw new HttpError(409, "PLAN_ITEM_LOGGED", "Bữa này đã được ghi vào nhật ký.");
        await trx(linkTable).where("plan_item_id", source.planItemId).delete();
      }
      const mealId = randomUUID();
      const multiplier = new Decimal(portions).div(source.recipeServings);
      const items = source.ingredients.map((ingredient) => toDiaryItem(ingredient, multiplier, mealId));
      if (!items.length) throw new HttpError(422, "EMPTY_RECIPE", "Công thức chưa có nguyên liệu để ghi bữa.");
      await trx("meals").insert({ id: mealId, owner_id: owner, meal_name: source.title, meal_type: mealTypeNames[source.mealType],
        consumed_on: source.date, source: "plan", idempotency_key: draft.id });
      await trx("meal_items").insert(items);
      await trx(linkTable).insert({ meal_id: mealId, plan_item_id: source.planItemId, plan_revision: source.planRevision });
      await findDraft(trx).update({ meal_id: mealId, confirmed_portions: portions });
      return { mealId };
    });
    response.json(result);
  });
}
