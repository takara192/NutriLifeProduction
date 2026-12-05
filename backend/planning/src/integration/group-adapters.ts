import { AsyncLocalStorage } from "node:async_hooks";
import { Decimal } from "decimal.js";
import type { Knex } from "knex";
import { HttpError, unauthorized } from "../http-error.ts";
import { accountCredentials, accountWriteAllowed, callAccount, verifyAccount } from "../../../integration/account-session.ts";
import type { AccountAccess } from "../../../integration/account-session.ts";
import type { MemberCAdapters } from "./member-c.ts";
import type { FoodSnapshot } from "../modules/recipes/food-reader.ts";
import type { MealType } from "../modules/weekly-plans/planning-readers.ts";
import { nutritionFoodId, nutritionFoodUuid, planMealDraftWriter } from "./plan-meals.ts";

type FoodRow = { id: number | string; owner_id: string | null; revision: number; name: string; calories: string; protein: string; carbs: string; fat: string };
type Serving = { name: string; grams: string };
type MealRow = { id: string; item_id: string; meal_type: string; calories: string; version: number; plan_item_id: string | null; plan_revision: number | null };
type AuthContext = { id: string; credentials: NonNullable<ReturnType<typeof accountCredentials>>; profile?: Promise<Profile> };
type Profile = { dietary_preferences: string[]; allergies: string[] };
const mealTypes: Record<string, MealType> = { "Bữa sáng": "BREAKFAST", "Bữa trưa": "LUNCH", "Bữa tối": "DINNER", "Bữa phụ": "SNACK" };
const decimal = (value: string | number) => new Decimal(value).toFixed(6);

function foodSnapshot(food: FoodRow, servings: Serving[]): FoodSnapshot<string> {
  const byName = new Map(servings.map((serving) => [serving.name, { unit: serving.name, factorToBase: decimal(serving.grams) }]));
  return { id: nutritionFoodUuid(food.id), name: food.name, visibility: food.owner_id ? "PRIVATE" : "PUBLIC", active: true, baseAmount: "100.000000", baseUnit: "g",
    nutrients: { energyKcal: decimal(food.calories), proteinG: decimal(food.protein), carbG: decimal(food.carbs), fatG: decimal(food.fat) },
    servings: [...byName.values()], tags: [], tagDataComplete: false, dataRevision: food.revision };
}

export function createAdapters(database: Knex, account?: AccountAccess): MemberCAdapters {
  const authenticated = new AsyncLocalStorage<AuthContext>();
  const visible = (connection: Knex, owner: string) => connection<FoodRow>("foods").where("is_active", 1).where((query) => query.whereNull("owner_id").orWhere("owner_id", owner));
  async function getFood(owner: string, foodId: string, trx?: Knex.Transaction) {
    const id = nutritionFoodId(foodId);
    if (!id) return null;
    const connection = trx ?? database;
    const query = visible(connection, owner).where("id", id);
    if (trx) query.forShare();
    const food = await query.first();
    if (!food) return null;
    const portions = connection<Serving>("food_servings").where("food_id", id).orderBy("id");
    if (trx) portions.forShare();
    return foodSnapshot(food, await portions);
  }

  async function accountJson<T>(path: string, auth: AuthContext): Promise<T | null> {
    try {
      const response = await callAccount(path, auth.credentials);
      if (response.status === 404) return null;
      if (!response.ok) throw new Error();
      return await response.json() as T;
    } catch { throw new HttpError(503, "ACCOUNT_UNAVAILABLE", "Chưa tải được dữ liệu từ tài khoản NutriMate."); }
  }

  return {
    authenticate: async (req, res, next) => {
      res.set("Cache-Control", "no-store");
      const credentials = accountCredentials(req);
      if (!credentials) return next(unauthorized());
      try {
        const identity = await (account ? account.verify(credentials) : verifyAccount(credentials));
        if (!identity) return next(unauthorized());
        req.auth = { userId: identity.id };
        authenticated.run({ id: identity.id, credentials }, next);
      } catch { next(new HttpError(503, "ACCOUNT_UNAVAILABLE", "Chưa kết nối được dịch vụ tài khoản.")); }
    },
    protectWrite: (req, _res, next) => {
      const auth = authenticated.getStore();
      if (!auth || !accountWriteAllowed(req, auth.credentials)) return next(new HttpError(403, "INVALID_WEB_REQUEST", "Yêu cầu từ web không hợp lệ."));
      next();
    },
    foods: {
      get: getFood,
      async search(userId, query, limit) {
        const foods = await visible(database, userId).where("name", "like", `%${query}%`).orderBy(["name", "id"]).limit(limit);
        const snapshots = await Promise.all(foods.map(({ id }) => getFood(userId, nutritionFoodUuid(id))));
        return snapshots.filter((food) => food !== null);
      },
    },
    goals: {
      async activeAt(userId, date) {
        const auth = authenticated.getStore();
        if (!auth || auth.id !== userId) throw unauthorized();
        auth.profile ??= account ? account.profile(userId)
          : accountJson<Profile>("/api/profile", auth).then((profile) => profile ?? { dietary_preferences: [], allergies: [] });
        const [goal, profile] = await Promise.all([
          account ? account.activeGoal(userId, date) : accountJson<{ id: string; effective_date: string; calories_target: number }>(`/api/goals/active?date=${date}`, auth),
          auth.profile,
        ]).catch(() => { throw new HttpError(503, "ACCOUNT_UNAVAILABLE", "Chưa tải được dữ liệu từ tài khoản NutriMate."); });
        if (!goal && !profile.allergies.length && !profile.dietary_preferences.length) return null;
        return { goalVersionId: goal?.id ?? `profile-${date}`, effectiveFrom: goal?.effective_date ?? date,
          energyKcal: goal ? decimal(goal.calories_target) : null, preferences: profile.dietary_preferences,
          avoidedFoodIds: [], avoidedTags: profile.allergies, profileRevision: 1 };
      },
    },
    meals: {
      async readConfirmed(userId, date, trx) {
        const query = (trx ?? database)("meals as m").innerJoin("meal_items as i", "i.meal_id", "m.id")
          .leftJoin("nutrimate_plan_meal_links as l", "l.meal_id", "m.id")
          .where("m.owner_id", userId).where("m.consumed_on", date)
          .select<MealRow[]>("m.id", "m.meal_type", "m.version", { item_id: "i.id" }, "i.calories", "l.plan_item_id", "l.plan_revision").orderBy(["m.id", "i.id"]);
        if (trx) query.forShare();
        return (await query).map((row) => ({ mealId: row.id, mealItemId: row.item_id, localDate: date,
          mealType: mealTypes[row.meal_type] ?? "SNACK", energyKcal: decimal(row.calories), revision: row.version,
          source: row.plan_item_id && row.plan_revision ? { planItemId: row.plan_item_id, planRevision: row.plan_revision } : null }));
      },
    },
    mealDrafts: planMealDraftWriter(database),
  };
}
