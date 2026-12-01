import { Router } from "express";
import { requireSession } from "../../auth.ts";
import { HttpError } from "../../http-error.ts";
import { uuid, validate } from "../recipes/recipe-input.ts";
import {
  addItemInput, changeItemInput, createPlanInput, deleteItemInput, draftInput,
  optionsInput, previewInput, suggestionInput, weekQuery,
} from "./planning-input.ts";
import type { MealDraftWriter, PlanService } from "./plan-service.ts";
import type { ShoppingService } from "../shopping/shopping-service.ts";
import { z } from "zod";
import { decimalPattern, revision } from "../recipes/recipe-input.ts";
const nonNegativeDecimal = z.string().trim().refine((value) => decimalPattern.test(value), "Nhập lượng hợp lệ.");

const shoppingUpdate = z.strictObject({
  expectedListRevision: revision,
  overrideQty: nonNegativeDecimal.nullable().optional(),
  status: z.enum(["PENDING", "PURCHASED"]).optional(),
}).refine(({ overrideQty, status }) => overrideQty !== undefined || status !== undefined, "Cần lượng chỉnh hoặc trạng thái.");
const refreshShopping = z.strictObject({ expectedPlanRevision: revision });

export function createPlanRouter(service: PlanService, draftWriter?: MealDraftWriter, shopping?: ShoppingService) {
  const router = Router();
  router.use(["/weekly-plans", "/weekly-plan-previews", "/weekly-plan-recipes", "/plan-items", "/shopping-items"], requireSession);
  router.get("/weekly-plans", async (req, res) => {
    const { week, revision } = validate(weekQuery, req.query);
    res.set("Cache-Control", "no-store").json(await service.readPlan(req.auth!.userId, week, revision));
  });
  router.get("/weekly-plan-recipes", async (req, res) => {
    const { date, mealType, q, page } = validate(optionsInput, req.query);
    res.set("Cache-Control", "no-store").json(await service.options(req.auth!.userId, { date, mealType }, q, page));
  });
  router.post("/weekly-plan-previews", async (req, res) => {
    const { weekStart, items } = validate(previewInput, req.body);
    res.json(await service.previewWeek(req.auth!.userId, weekStart, items));
  });
  router.post("/weekly-plans", async (req, res) => {
    const plan = await service.create(req.auth!.userId, validate(createPlanInput, req.body));
    res.location(`/api/v1/weekly-plans?week=${plan.plan.weekStart}`).status(201).json(plan);
  });
  router.post("/weekly-plans/:id/suggestions", async (req, res) => {
    res.json(await service.suggestions(req.auth!.userId, validate(uuid, req.params.id), validate(suggestionInput, req.body)));
  });
  router.post("/weekly-plans/:id/items", async (req, res) => {
    res.status(201).json(await service.add(req.auth!.userId, validate(uuid, req.params.id), validate(addItemInput, req.body)));
  });
  router.get("/weekly-plans/:id/shopping-list", async (req, res) => {
    if (!shopping) throw new HttpError(503, "SHOPPING_UNAVAILABLE", "Danh sách mua sắm chưa được kết nối.");
    res.set("Cache-Control", "no-store").json(await shopping.read(req.auth!.userId, validate(uuid, req.params.id)));
  });
  router.post("/weekly-plans/:id/shopping-list/refresh", async (req, res) => {
    if (!shopping) throw new HttpError(503, "SHOPPING_UNAVAILABLE", "Danh sách mua sắm chưa được kết nối.");
    const { expectedPlanRevision } = validate(refreshShopping, req.body);
    res.json(await shopping.refresh(req.auth!.userId, validate(uuid, req.params.id), expectedPlanRevision));
  });
  router.patch("/shopping-items/:id", async (req, res) => {
    if (!shopping) throw new HttpError(503, "SHOPPING_UNAVAILABLE", "Danh sách mua sắm chưa được kết nối.");
    res.json(await shopping.updateItem(req.auth!.userId, validate(uuid, req.params.id), validate(shoppingUpdate, req.body)));
  });
  router.patch("/plan-items/:id", async (req, res) => {
    const input = validate(changeItemInput, req.body);
    res.json(await service.change(req.auth!.userId, validate(uuid, req.params.id), input.expectedPlanRevision, input));
  });
  router.delete("/plan-items/:id", async (req, res) => {
    const { expectedPlanRevision } = validate(deleteItemInput, req.query);
    res.json(await service.change(req.auth!.userId, validate(uuid, req.params.id), expectedPlanRevision));
  });
  router.post("/plan-items/:id/meal-draft", async (req, res) => {
    const itemId = validate(uuid, req.params.id);
    const { expectedPlanRevision, requestId } = validate(draftInput, req.body);
    const userId = req.auth!.userId;
    if (!draftWriter) throw new HttpError(503, "MEAL_DRAFT_UNAVAILABLE", "Nhật ký ăn uống chưa kết nối với thực đơn.");
    res.status(201).json(await draftWriter.createFromPlan(
      userId, { requestId, planItemId: itemId, expectedPlanRevision }, (trx) => service.readForDraft(userId, itemId, expectedPlanRevision, trx),
    ));
  });
  return router;
}
