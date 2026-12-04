import { randomUUID } from "node:crypto";
import { Decimal } from "decimal.js";
import type { Knex } from "knex";
import { decimalColumn, decimalParameter } from "../../../../db/decimal-columns.ts";
import { transaction } from "../../../../db/transaction.ts";
import { HttpError, notFound } from "../../http-error.ts";
import type { RecipeRepository } from "../recipes/recipe-repository.ts";
import type { Plan, PlanRepository } from "../weekly-plans/plan-repository.ts";
import { requireRevision } from "../weekly-plans/plan-repository.ts";
import type { StoredDish } from "../weekly-plans/planning-rules.ts";
import { deriveShoppingGroups, reconcileShoppingItem } from "./shopping-rules.ts";
import type { Contribution, ItemStatus } from "./shopping-rules.ts";

const Exact = Decimal.clone({ precision: 50, rounding: Decimal.ROUND_HALF_UP });
interface ListRow { id: string; planId: string; sourceRevision: number | null; revision: number; state: "STALE" | "CURRENT" }
interface ItemRow { id: string; listId: string; foodId: string; name: string; unit: string; computedQty: string; overrideQty: string | null; previousComputedQty: string | null; status: ItemStatus; sourceFingerprint: string; contributionsJson: string; archivedSnapshotJson: string | null }
export interface ArchivedShoppingSnapshot {
  status: Exclude<ItemStatus, "ARCHIVED">;
  computedQty: string;
  overrideQty: string | null;
  purchaseQty: string;
  contributions: Contribution[];
}

function stale() { return new HttpError(409, "SHOPPING_LIST_STALE", "Thực đơn đã đổi. Hãy làm mới danh sách mua sắm trước."); }
function conflict(revision: number) { return new HttpError(409, "SHOPPING_LIST_REVISION_CONFLICT", "Danh sách mua sắm đã thay đổi. Hãy tải lại.", { currentRevision: revision }); }

export class ShoppingService {
  private readonly db: Knex;
  private readonly plans: PlanRepository;
  private readonly recipes: RecipeRepository;

  constructor(db: Knex, plans: PlanRepository, recipes: RecipeRepository) {
    this.db = db;
    this.plans = plans;
    this.recipes = recipes;
  }

  private async plan(userId: string, planId: string, trx?: Knex.Transaction, lock = false): Promise<Plan> {
    const plan = await this.plans.findPlan(userId, { id: planId }, trx, lock);
    if (!plan) throw notFound();
    return plan;
  }

  private async list(trx: Knex.Transaction, planId: string, lock = false): Promise<ListRow | undefined> {
    const query = trx("ShoppingLists").where({ planId });
    if (lock) query.forUpdate();
    else query.forShare();
    return query.first<ListRow>();
  }

  async read(userId: string, planId: string) {
    return transaction(this.db, async (trx) => {
      const plan = await this.plan(userId, planId, trx);
      const list = await this.list(trx, planId);
      const items = list ? await trx("ShoppingItems").where({ listId: list.id })
        .select<ItemRow[]>("id", "listId", "foodId", "name", "unit", decimalColumn(trx, "computedQty"),
          decimalColumn(trx, "overrideQty"), decimalColumn(trx, "previousComputedQty"), "status", "sourceFingerprint", "contributionsJson", "archivedSnapshotJson")
        .orderBy(["status", "name", "unit"]) : [];
      const isStale = !list || list.sourceRevision !== plan.revision || list.state !== "CURRENT";
      return {
        id: list?.id.toLowerCase() ?? null, planId: plan.id, sourceRevision: list?.sourceRevision ?? null, planRevision: plan.revision,
        revision: list?.revision ?? 0, state: isStale ? "STALE" : "CURRENT",
        items: items.map((item) => this.mapItem(item)),
      };
    });
  }

  private mapItem(item: ItemRow) {
    return { id: item.id.toLowerCase(), foodId: item.foodId.toLowerCase(), name: item.name, unit: item.unit,
      computedQty: item.computedQty, overrideQty: item.overrideQty, previousComputedQty: item.previousComputedQty,
      status: item.status, contributions: JSON.parse(item.contributionsJson) as Contribution[],
      archivedSnapshot: item.archivedSnapshotJson ? JSON.parse(item.archivedSnapshotJson) as ArchivedShoppingSnapshot : null };
  }

  private async derive(userId: string, trx: Knex.Transaction, dishes: StoredDish[]) {
    const sources = [];
    for (const dish of dishes) {
      const recipe = await this.recipes.getVersion(userId, dish.recipeId, dish.recipeVersionId, trx);
      sources.push({ dish, recipe });
    }
    return deriveShoppingGroups(sources);
  }

  async refresh(userId: string, planId: string, expectedPlanRevision: number) {
    return transaction(this.db, async (trx) => {
      const plan = await this.plan(userId, planId, trx, true);
      requireRevision(plan, expectedPlanRevision);
      const dishes = await this.plans.readItems(trx, plan);
      const derived = await this.derive(userId, trx, dishes);
      const list = await this.list(trx, planId, true);
      const listId = list?.id.toLowerCase() ?? randomUUID();
      if (!list) await trx("ShoppingLists").insert({ id: listId, planId, sourceRevision: null, revision: 0, state: "STALE" });
      let changed = !list || list.sourceRevision !== plan.revision || list.state !== "CURRENT";
      const previousRows = await trx("ShoppingItems").where({ listId })
        .select<ItemRow[]>("id", "listId", "foodId", "name", "unit", decimalColumn(trx, "computedQty"),
          decimalColumn(trx, "overrideQty"), decimalColumn(trx, "previousComputedQty"), "status", "sourceFingerprint", "contributionsJson", "archivedSnapshotJson");
      const previous = new Map(previousRows.map((row) => [JSON.stringify([row.foodId.toLowerCase(), row.unit]), row]));
      const nextKeys = new Set<string>();
      for (const group of derived) {
        const key = JSON.stringify([group.foodId, group.unit]); nextKeys.add(key);
        const old = previous.get(key);
        const { unchanged, status, previousComputedQty } = reconcileShoppingItem(old, group);
        const row = { name: group.name, computedQty: decimalParameter(trx, group.computedQty),
          overrideQty: old?.overrideQty === null || old?.overrideQty === undefined ? null : decimalParameter(trx, old.overrideQty),
          previousComputedQty: previousComputedQty === null ? null : decimalParameter(trx, previousComputedQty),
          status, sourceFingerprint: group.sourceFingerprint, contributionsJson: JSON.stringify(group.contributions), updatedAt: trx.raw("UTC_TIMESTAMP(3)") };
        if (old) {
          const needsWrite = !unchanged || old.status === "ARCHIVED" || old.name !== group.name
            || old.contributionsJson !== JSON.stringify(group.contributions);
          if (needsWrite) { changed = true; await trx("ShoppingItems").where({ id: old.id }).update(row); }
        } else {
          changed = true;
          await trx("ShoppingItems").insert({ id: randomUUID(), listId, foodId: group.foodId, unit: group.unit, ...row });
        }
      }
      for (const [key, old] of previous) if (!nextKeys.has(key) && old.status !== "ARCHIVED") {
        changed = true;
        const archivedSnapshot: ArchivedShoppingSnapshot = { status: old.status, computedQty: old.computedQty,
          overrideQty: old.overrideQty, purchaseQty: old.overrideQty ?? old.computedQty,
          contributions: JSON.parse(old.contributionsJson) as Contribution[] };
        await trx("ShoppingItems").where({ id: old.id }).update({ computedQty: decimalParameter(trx, "0"), previousComputedQty: decimalParameter(trx, old.computedQty), status: "ARCHIVED", contributionsJson: "[]",
          archivedSnapshotJson: JSON.stringify(archivedSnapshot), updatedAt: trx.raw("UTC_TIMESTAMP(3)") });
      }
      if (!changed) return this.readInTransaction(trx, plan, listId, list!.revision);
      const nextRevision = (list?.revision ?? 0) + 1;
      await trx("ShoppingLists").where({ id: listId }).update({ sourceRevision: plan.revision, revision: nextRevision, state: "CURRENT", updatedAt: trx.raw("UTC_TIMESTAMP(3)") });
      return this.readInTransaction(trx, plan, listId, nextRevision);
    });
  }

  private async readInTransaction(trx: Knex.Transaction, plan: Plan, listId: string, revision: number) {
    const rows = await trx("ShoppingItems").where({ listId })
      .select<ItemRow[]>("id", "listId", "foodId", "name", "unit", decimalColumn(trx, "computedQty"), decimalColumn(trx, "overrideQty"), decimalColumn(trx, "previousComputedQty"), "status", "sourceFingerprint", "contributionsJson", "archivedSnapshotJson")
      .orderBy(["status", "name", "unit"]);
    return { id: listId, planId: plan.id, sourceRevision: plan.revision, planRevision: plan.revision, revision, state: "CURRENT" as const, items: rows.map((row) => this.mapItem(row)) };
  }

  async updateItem(userId: string, itemId: string, input: { expectedListRevision: number; overrideQty?: string | null; status?: "PENDING" | "PURCHASED" }) {
    return transaction(this.db, async (trx) => {
      const found = await trx("ShoppingItems").where({ id: itemId }).first<{ listId: string }>();
      if (!found) throw notFound();
      const planRow = await trx("ShoppingLists").where({ id: found.listId }).first<{ planId: string }>();
      if (!planRow) throw notFound();
      const plan = await this.plan(userId, planRow.planId, trx, true);
      const list = await this.list(trx, plan.id, true);
      if (!list) throw notFound();
      if (list.sourceRevision !== plan.revision || list.state !== "CURRENT") throw stale();
      if (list.revision !== input.expectedListRevision) throw conflict(list.revision);
      const row = await trx("ShoppingItems").where({ id: itemId, listId: list.id }).first<ItemRow>();
      if (!row) throw notFound();
      if (row.status === "ARCHIVED") throw new HttpError(409, "SHOPPING_ITEM_ARCHIVED", "Nguyên liệu này không còn trong thực đơn.");
      if (input.overrideQty !== undefined && input.overrideQty !== null) {
        const value = new Exact(input.overrideQty);
        if (value.lt(0) || value.gte("1000000000000")) throw new HttpError(422, "INVALID_OVERRIDE", "Lượng chỉnh phải từ 0 trở lên và nằm trong phạm vi lưu trữ.", { errors: [{ field: "overrideQty", code: "INVALID_OVERRIDE", message: "Nhập lượng hợp lệ." }] });
      }
      if (row.status === "NEEDS_REVIEW" && input.status === undefined) throw new HttpError(409, "SHOPPING_REVIEW_REQUIRED", "Hãy xác nhận trạng thái sau khi xem lại thay đổi.");
      const changed = await trx("ShoppingLists").where({ id: list.id, revision: list.revision }).update({ revision: list.revision + 1, updatedAt: trx.raw("UTC_TIMESTAMP(3)") });
      if (changed !== 1) throw conflict(list.revision);
      await trx("ShoppingItems").where({ id: itemId }).update({
        ...(input.overrideQty !== undefined ? { overrideQty: input.overrideQty === null ? null : decimalParameter(trx, input.overrideQty) } : {}),
        ...(input.status ? { status: input.status } : {}), updatedAt: trx.raw("UTC_TIMESTAMP(3)"),
      });
      const updated = await trx("ShoppingItems").where({ id: itemId }).select<ItemRow[]>("id", "listId", "foodId", "name", "unit", decimalColumn(trx, "computedQty"), decimalColumn(trx, "overrideQty"), decimalColumn(trx, "previousComputedQty"), "status", "sourceFingerprint", "contributionsJson", "archivedSnapshotJson").first();
      return { ...this.mapItem(updated!), listRevision: list.revision + 1 };
    });
  }
}
