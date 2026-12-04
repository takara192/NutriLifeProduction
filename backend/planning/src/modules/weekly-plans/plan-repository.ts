import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import { decimalColumn, decimalParameter } from "../../../../db/decimal-columns.ts";
import { transaction } from "../../../../db/transaction.ts";
import { HttpError, notFound } from "../../http-error.ts";
import type { FoodNutrients } from "../recipes/food-reader.ts";
import type { MealType } from "./planning-readers.ts";
import { nutritionForPortions } from "./planning-rules.ts";
import type { PlannedDish, StoredDish } from "./planning-rules.ts";

export interface Plan {
  id: string;
  weekStart: string;
  revision: number;
}

interface DishRow {
  id: string;
  date: string;
  mealType: MealType;
  recipeVersionId: string;
  recipeId: string;
  title: string;
  portions: string;
  fromRevision: number;
  perServingJson: string;
}

interface PlanRequest {
  userId: string;
  operation: "CREATE_WEEK" | "ADD_ITEM";
  requestId: string;
  payloadHash: string;
}

export function requireRevision(plan: Plan, expected: number) {
  if (plan.revision !== expected) {
    throw new HttpError(409, "PLAN_REVISION_CONFLICT", "Thực đơn đã thay đổi. Hãy tải lại trước khi xác nhận.", {
      currentRevision: plan.revision,
    });
  }
}

export class PlanRepository {
  private readonly db: Knex;

  constructor(db: Knex) {
    this.db = db;
  }

  transaction<T>(run: (trx: Knex.Transaction) => Promise<T>) {
    return transaction(this.db, run);
  }

  async findPlan(userId: string, key: { id: string } | { weekStart: string }, db = this.db, write = false): Promise<Plan | null> {
    const query = db("WeeklyPlans").where({ userId, ...key });
    if (write) query.forUpdate();
    else if (db.isTransaction) query.forShare();
    const row = await query.select<Plan[]>("id", "revision", "weekStart").first();
    return row ? { ...row, id: row.id.toLowerCase() } : null;
  }

  async planIdForItem(userId: string, itemId: string, db = this.db) {
    const row = await db({ i: "PlanItems" }).join({ p: "WeeklyPlans" }, "p.id", "i.planId")
      .where({ "i.id": itemId, "p.userId": userId }).first<{ planId: string }>("i.planId");
    if (!row) throw notFound();
    return row.planId.toLowerCase();
  }

  async readItems(db: Knex, plan: Plan, revision = plan.revision): Promise<StoredDish[]> {
    const current = db({ i: "PlanItems" }).where({ "i.planId": plan.id, "i.state": "ACTIVE" })
      .where("i.fromRevision", "<=", revision)
      .select("i.id", "i.date", "i.mealType", "i.recipeVersionId", "i.portions", "i.fromRevision");
    if (revision < plan.revision) {
      const past = db({ h: "PlanItemHistory" }).join({ i: "PlanItems" }, "i.id", "h.planItemId")
        .where("i.planId", plan.id).where("h.fromRevision", "<=", revision).where("h.toRevision", ">", revision)
        .select("i.id", "h.date", "h.mealType", "h.recipeVersionId", "h.portions", "h.fromRevision");
      current.unionAll([past]);
    }
    const rows = await db.from(current.as("i")).join({ v: "RecipeVersions" }, "i.recipeVersionId", "v.id")
      .select<DishRow[]>("i.id", "i.mealType", "i.recipeVersionId", "i.fromRevision", "v.recipeId", "v.title",
        "i.date", decimalColumn(db, "i.portions", "portions"),
        db.raw("CAST(JSON_EXTRACT(v.previewJson, '$.perServing') AS CHAR) AS perServingJson"))
      .orderBy(["i.date", "i.mealType", "i.id"]);
    return rows.map(({ perServingJson, ...row }) => ({
      ...row, id: row.id.toLowerCase(), recipeVersionId: row.recipeVersionId.toLowerCase(), recipeId: row.recipeId.toLowerCase(),
      nutrients: nutritionForPortions(JSON.parse(perServingJson) as FoodNutrients, row.portions),
    }));
  }

  async create(trx: Knex.Transaction, userId: string, weekStart: string, items: readonly PlannedDish[]) {
    const plan = { id: randomUUID(), weekStart, revision: 1 };
    try { await trx("WeeklyPlans").insert({ ...plan, userId }); }
    catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "ER_DUP_ENTRY") {
        const existing = await this.findPlan(userId, { weekStart }, trx, true);
        if (existing) throw new HttpError(409, "WEEK_ALREADY_EXISTS", "Tuần này đã có thực đơn.", { currentRevision: existing.revision });
      }
      throw error;
    }
    const rows: StoredDish[] = [];
    // Bound each INSERT to keep packets small.
    for (let offset = 0; offset < items.length; offset += 100) {
      const slice = items.slice(offset, offset + 100).map((item) => ({ ...item, id: randomUUID(), fromRevision: 1 }));
      await trx("PlanItems").insert(slice.map((item) => this.activeRow(trx, plan.id, item)));
      rows.push(...slice);
    }
    return { plan, items: rows };
  }

  async add(trx: Knex.Transaction, plan: Plan, item: PlannedDish): Promise<StoredDish> {
    const revision = await this.advance(trx, plan);
    const stored = { ...item, id: randomUUID(), fromRevision: revision };
    await trx("PlanItems").insert(this.activeRow(trx, plan.id, stored));
    return stored;
  }

  async change(trx: Knex.Transaction, plan: Plan, previous: StoredDish, next: PlannedDish | null) {
    const revision = await this.advance(trx, plan);
    await trx("PlanItemHistory").insert({
      planItemId: previous.id, date: previous.date, mealType: previous.mealType,
      recipeVersionId: previous.recipeVersionId, portions: decimalParameter(trx, previous.portions),
      fromRevision: previous.fromRevision, toRevision: revision,
    });
    await trx("PlanItems").where({ id: previous.id, planId: plan.id }).update(next ? {
      recipeVersionId: next.recipeVersionId, portions: decimalParameter(trx, next.portions), fromRevision: revision,
    } : { state: "ARCHIVED", fromRevision: revision });
    return revision;
  }

  async replay<T>(trx: Knex.Transaction, request: PlanRequest): Promise<T | null> {
    const { payloadHash, ...key } = request;
    await trx("PlanRequests").insert({ ...request, responseJson: null })
      .onConflict(["userId", "operation", "requestId"]).merge(["requestId"]);
    const row = await trx("PlanRequests").where(key).forUpdate().first<{ payloadHash: string; responseJson: string | null }>();
    if (!row) throw new Error("Missing reserved plan request.");
    if (row.payloadHash !== payloadHash) {
      throw new HttpError(409, "REQUEST_ID_CONFLICT", "Mã yêu cầu đã được dùng cho nội dung khác.");
    }
    return row.responseJson ? JSON.parse(row.responseJson) as T : null;
  }

  async saveResponse(trx: Knex.Transaction, request: PlanRequest, response: unknown) {
    const { payloadHash, ...key } = request;
    await trx("PlanRequests").where(key).update({ responseJson: JSON.stringify(response) });
  }

  private async advance(trx: Knex.Transaction, plan: Plan) {
    const revision = plan.revision + 1;
    const changed = await trx("WeeklyPlans").where({ id: plan.id, revision: plan.revision })
      .update({ revision, updatedAt: trx.raw("UTC_TIMESTAMP(3)") });
    if (changed !== 1) throw new HttpError(409, "PLAN_REVISION_CONFLICT", "Thực đơn đã thay đổi.");
    return revision;
  }

  private activeRow(trx: Knex.Transaction, planId: string, item: StoredDish) {
    return {
      planId, id: item.id, date: item.date, mealType: item.mealType, recipeVersionId: item.recipeVersionId,
      portions: decimalParameter(trx, item.portions), state: "ACTIVE", fromRevision: item.fromRevision,
    };
  }
}
