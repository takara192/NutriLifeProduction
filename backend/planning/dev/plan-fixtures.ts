import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { Knex } from "knex";
import { z } from "zod";
import { requireSession } from "../src/auth.ts";
import { HttpError, notFound } from "../src/http-error.ts";
import { positiveDecimal, uuid, validate } from "../src/modules/recipes/recipe-input.ts";
import { boundedNutrition, nutritionForPortions } from "../src/modules/weekly-plans/planning-rules.ts";
import type { MealLine } from "../src/modules/weekly-plans/planning-rules.ts";
import type { MealDraftSource, MealDraftWriter, PlanGoalReader, PlanMealReader, PlanService } from "../src/modules/weekly-plans/plan-service.ts";
import { demoUsers } from "./recipe-catalog.ts";

export const demoGoals: PlanGoalReader = {
  async activeAt(userId) {
    return userId === demoUsers.demo1 ? {
      goalVersionId: "3502d969-f102-49d0-9faf-5c8903efd164", effectiveFrom: "2000-01-01",
      energyKcal: "1800", avoidedFoodIds: [], avoidedTags: [], preferences: [], profileRevision: 1,
    } : null;
  },
};

interface Draft {
  userId: string;
  source: MealDraftSource;
  confirmed: boolean;
}

export function createPlanFixtures(db: Knex) {
  const drafts = new Map<string, Draft>();
  const requests = new Map<string, { draftId: string; planItemId: string; revision: number }>();
  const confirmed = new Map<string, MealLine[]>();
  const meals: PlanMealReader = {
    async readConfirmed(userId, date) {
      return (confirmed.get(userId) ?? []).filter((line) => line.localDate === date);
    },
  };
  const writer: MealDraftWriter = {
    async createFromPlan(userId, command, readSource) {
      const { requestId, planItemId, expectedPlanRevision } = command;
      const key = `${userId}/${requestId}`;
      return db.transaction(async (trx) => {
        function replay() {
          const found = requests.get(key);
          if (!found) return null;
          if (found.planItemId !== planItemId || found.revision !== expectedPlanRevision) {
            throw new HttpError(409, "REQUEST_ID_CONFLICT", "Mã yêu cầu đã được dùng cho bản nháp khác.");
          }
          return { draftId: found.draftId, url: `/dev/meal-drafts/${found.draftId}` };
        }
        const previous = replay();
        if (previous) return previous;
        const source = await readSource(trx);
        const concurrent = replay();
        if (concurrent) return concurrent;
        const draftId = randomUUID();
        drafts.set(draftId, { userId, source, confirmed: false });
        requests.set(key, { draftId, planItemId, revision: expectedPlanRevision });
        return { draftId, url: `/dev/meal-drafts/${draftId}` };
      });
    },
  };
  function demoDraftRoutes(service: PlanService) {
    const router = Router();
    router.use("/dev/meal-drafts", requireSession);
    function getDraft(userId: string, id: string) {
      const draft = drafts.get(id);
      if (!draft || draft.userId !== userId) throw notFound();
      return draft;
    }
    router.get("/dev/meal-drafts/:id", (req, res) => {
      const { source, confirmed: isConfirmed } = getDraft(req.auth!.userId, validate(uuid, req.params.id));
      res.json({ source, confirmed: isConfirmed });
    });
    router.post("/dev/meal-drafts/:id/confirm", async (req, res) => {
      const userId = req.auth!.userId;
      const draft = getDraft(userId, validate(uuid, req.params.id));
      const { portions } = validate(z.strictObject({ portions: positiveDecimal }), req.body);
      const { source } = draft;
      await db.transaction(async (trx) => {
        if (draft.confirmed) return;
        await service.readForDraft(userId, source.planItemId, source.planRevision, trx);
        if (draft.confirmed) return;
        const previous = confirmed.get(userId) ?? [];
        if (previous.some((line) => line.source?.planItemId === source.planItemId)) {
          throw new HttpError(409, "PLAN_ITEM_LOGGED", "Món này đã có trong nhật ký demo.");
        }
        const nutrients = boundedNutrition(nutritionForPortions(source.nutrientsPerServing, portions));
        previous.push({
          mealId: randomUUID(), mealItemId: randomUUID(), localDate: source.date, mealType: source.mealType,
          energyKcal: nutrients.energyKcal, revision: 1,
          source: { planItemId: source.planItemId, planRevision: source.planRevision },
        });
        confirmed.set(userId, previous);
        draft.confirmed = true;
      });
      res.status(204).end();
    });
    return router;
  }
  return { meals, writer, demoDraftRoutes };
}
