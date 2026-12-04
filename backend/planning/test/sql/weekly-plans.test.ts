import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:http";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import knex from "knex";
import { createDevelopmentApi } from "../../dev/recipe-api.ts";
import { demoFoodIds } from "../../dev/recipe-catalog.ts";
import { createApp } from "../../src/app.ts";
import { readDatabaseConfig } from "../../../config.ts";
import type { RecipeDetail } from "../../src/modules/recipes/recipe-repository.ts";
import type { Plan } from "../../src/modules/weekly-plans/plan-repository.ts";
import type { MealDraftSource, PlanGoalReader, PlanService } from "../../src/modules/weekly-plans/plan-service.ts";
import type { PlannedDish, StoredDish, Warning } from "../../src/modules/weekly-plans/planning-rules.ts";

type Week = Awaited<ReturnType<PlanService["readPlan"]>>;
type Result = { plan: Plan; items: StoredDish[] };
type Preview = { items: PlannedDish[]; sourceToken: string; warnings: Warning[]; days: Week["days"] };
type Mutation = { planItemId: string; planRevision: number; shoppingListState: string };
type Failure = { code: string; currentRevision?: number };

test("C2/C3 plans, shopping reconciliation, stale sources and concurrent writes on MySQL", async () => {
  const config = readDatabaseConfig(process.env);
  if (process.env.NODE_ENV !== "test" || !/^NutriMateTest(?:_[a-zA-Z0-9]+)*$/.test(config.connection.database)) {
    throw new Error("C2 integration tests require a dedicated NutriMateTest database.");
  }
  const db = knex(config);
  const migrations = { directory: fileURLToPath(new URL("../../../db/migrations/", import.meta.url)),
    loadExtensions: [".ts"], tableName: "knex_migrations_c2_verification" };
  let migrated = false;
  let server: Server | undefined;
  try {
    assert.equal(await db.schema.hasTable("WeeklyPlans"), false, "Use a clean integration database.");
    await db.migrate.latest(migrations);
    migrated = true;
    let profileRevision = 1;
    let avoided: string[] = [];
    let noGoal = false;
    const goals: PlanGoalReader = {
      async activeAt(_userId, date) {
        if (noGoal) return null;
        const late = date >= "2026-11-26";
        return { goalVersionId: late ? "f7526c7e-a843-48be-8a8b-080b057b3cad" : "b236960f-e798-422b-805e-19012ddb134c",
          effectiveFrom: late ? "2026-11-26" : "2026-11-23", preferences: [], avoidedTags: avoided,
          avoidedFoodIds: [], energyKcal: late ? "2000" : "1800", profileRevision };
      },
    };
    server = createApp(() => db.raw("SELECT 1"), createDevelopmentApi(db, undefined, { goals })).listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    let cookie = "";
    const call = (path: string, method = "GET", data?: unknown, session = cookie) => fetch(
      `http://127.0.0.1:${address.port}/api/v1${path}`, {
        method, headers: { cookie: session, ...(data === undefined ? {} : { "content-type": "application/json" }) },
        body: data === undefined ? undefined : JSON.stringify(data),
      },
    );
    async function json<T>(pending: Promise<Response>, status: number): Promise<T> {
      const response = await pending;
      const body = await response.json();
      assert.equal(response.status, status, JSON.stringify(body));
      return body as T;
    }
    async function login(account: string) {
      const response = await call("/dev/session", "POST", { account }, "");
      assert.equal(response.status, 204);
      return response.headers.get("set-cookie")!.split(";")[0];
    }
    const other = await login("demo2");
    await json<Failure>(call("/weekly-plans"), 401);
    cookie = await login("demo1");
    const monday = "2026-11-23";
    const weekQuery = `/weekly-plans?week=${monday}`;
    const recipeBody = { title: "Hai trứng C2", servings: "1", mealTypes: [], ingredients: [
      { foodId: demoFoodIds.eggs, amount: "2", unit: "quả" },
    ] };
    const recipe = await json<RecipeDetail>(call("/recipes", "POST", { ...recipeBody, state: "ACTIVE", requestId: randomUUID() }), 201);
    const version = recipe.published!.id;
    const item = { date: monday, mealType: "LUNCH", recipeVersionId: version, portions: "1" };
    const next = { ...item, mealType: "DINNER", portions: "1.5" };
    const previewPath = "/weekly-plan-previews";
    const planInput = { weekStart: "2026-11-28", items: [item, next], requestId: randomUUID() };
    const initial = await json<Week>(call(weekQuery), 200);
    assert.equal(initial.plan, null);
    assert.deepEqual(initial.days.map((day) => day.targetKcal), ["1800.000000", "1800.000000", "1800.000000",
      "2000.000000", "2000.000000", "2000.000000", "2000.000000"]);

    const generated = await json<Preview>(call(previewPath, "POST", { weekStart: monday }), 200);
    assert.equal(generated.items.length, 21);
    assert.equal((await json<Week>(call(weekQuery), 200)).plan, null);
    const asInput = ({ date, mealType, recipeVersionId, portions }: PlannedDish) => ({ date, mealType, recipeVersionId, portions });
    profileRevision++;
    assert.equal((await json<Failure>(call("/weekly-plans", "POST", {
      weekStart: monday, items: generated.items.map(asInput), sourceToken: generated.sourceToken, requestId: randomUUID(),
    }), 409)).code, "SUGGESTION_STALE");
    const weekTwo = "2026-11-30";
    const weekTwoPreview = await json<Preview>(call(previewPath, "POST", { weekStart: weekTwo }), 200);
    const createFromPreview = () => call("/weekly-plans", "POST", { weekStart: weekTwo,
      items: weekTwoPreview.items.map(asInput), sourceToken: weekTwoPreview.sourceToken, requestId: randomUUID() });
    const attempts = await Promise.all([createFromPreview(), createFromPreview()]);
    assert.deepEqual(attempts.map((response) => response.status).sort(), [201, 409]);
    const generatedSuccess = await attempts.find((response) => response.ok)!.json() as Result;
    assert.equal(generatedSuccess.items.length, 21);
    assert.equal(generatedSuccess.plan.revision, 1);

    avoided = ["EGG"];
    const filtered = await json<Preview>(call(previewPath, "POST", { weekStart: monday }), 200);
    assert.equal(filtered.items.length, 0);
    assert.ok(filtered.warnings.some(({ code }) => code === "NO_CANDIDATES"));
    assert.equal((await json<Failure>(call("/weekly-plans", "POST", planInput), 422)).code, "AVOIDED_INGREDIENT");
    avoided = [];
    assert.equal((await json<Failure>(call("/weekly-plans", "POST", { ...planInput, items: [{ ...item, date: weekTwo }] }), 422)).code, "DATE_OUTSIDE_WEEK");
    await json<Failure>(call("/weekly-plans", "POST", { ...planInput, items: [{ ...item, portions: "0" }] }), 422);
    await json<Failure>(call("/weekly-plans", "POST", planInput, other), 404);
    noGoal = true;
    const manual = await json<Preview>(call(previewPath, "POST", { weekStart: monday, items: planInput.items }), 200);
    assert.equal(manual.days[0].planned.energyKcal, "360.000000");
    assert.equal(manual.days[0].targetKcal, null);
    const [created, replay] = await Promise.all([
      json<Result>(call("/weekly-plans", "POST", planInput), 201), json<Result>(call("/weekly-plans", "POST", planInput), 201),
    ]);
    noGoal = false;
    assert.deepEqual(created, replay);
    assert.deepEqual(created.plan.weekStart, monday);
    assert.equal((await json<Failure>(call("/weekly-plans", "POST", { ...planInput, requestId: randomUUID() }), 409)).code, "WEEK_ALREADY_EXISTS");

    const [lunch, dinner] = created.items;
    const plan = created.plan;
    const itemPath = `/plan-items/${dinner.id}`;
    const draftsPath = `/plan-items/${lunch.id}/meal-draft`;
    const suggestionsPath = `/weekly-plans/${plan.id}/suggestions`;
    const suggest = { expectedPlanRevision: 1, planItemId: dinner.id };
    const oldSource = await json<{ sourceToken: string; remainingKcal: string; candidates: PlannedDish[] }>(
      call(suggestionsPath, "POST", suggest), 200);
    assert.equal(oldSource.remainingKcal, "1656.000000");
    assert.ok(oldSource.candidates.length > 0);
    assert.equal((await json<Week>(call(weekQuery), 200)).revision, 1);
    await json<Failure>(call(suggestionsPath, "POST", suggest, other), 404);
    assert.equal((await json<Week>(call(weekQuery, "GET", undefined, other), 200)).plan, null);

    const draftCommand = { expectedPlanRevision: 1, requestId: randomUUID() };
    const draft = await json<{ draftId: string; url: string }>(call(draftsPath, "POST", draftCommand), 201);
    assert.deepEqual(await json(call(draftsPath, "POST", draftCommand), 201), draft);
    const draftPath = `/dev/meal-drafts/${draft.draftId}`;
    const staged = await json<{ source: MealDraftSource; confirmed: boolean }>(call(draftPath), 200);
    assert.equal(staged.source.recipeVersionId, version);
    assert.equal(staged.source.ingredients[0].normalizedQty, "2.000000");
    assert.equal(staged.confirmed, false);
    const beforeConfirmation = await json<Week>(call(weekQuery), 200);
    assert.equal(beforeConfirmation.days[0].actualKcal, "0.000000");
    assert.equal((await call(`${draftPath}/confirm`, "POST", { portions: "0.75" })).status, 204);

    const expired = oldSource.candidates[0];
    assert.equal((await json<Failure>(call(itemPath, "PATCH", {
      expectedPlanRevision: 1, recipeVersionId: expired.recipeVersionId, portions: expired.portions, sourceToken: oldSource.sourceToken,
    }), 409)).code, "SUGGESTION_STALE");
    assert.equal((await json<Failure>(call(`/plan-items/${lunch.id}?expectedPlanRevision=1`, "DELETE"), 409)).code, "PLAN_ITEM_LOGGED");
    const adjusted = await json<Awaited<ReturnType<PlanService["suggestions"]>>>(call(suggestionsPath, "POST", suggest), 200);
    assert.equal(adjusted.remainingKcal, "1692.000000");
    const first = adjusted.candidates[0];
    assert.equal(first.ingredients[0].delta, "1.000000");
    const change = { recipeVersionId: first.recipeVersionId, portions: first.portions, expectedPlanRevision: 1, sourceToken: adjusted.sourceToken };
    const updates = await Promise.all([call(itemPath, "PATCH", change), call(itemPath, "PATCH", change)]);
    assert.deepEqual(updates.map((value) => value.status).sort(), [200, 409]);
    const update = await updates.find((value) => value.ok)!.json() as Mutation;
    assert.equal(update.planRevision, 2);
    assert.equal(update.shoppingListState, "refresh_required");

    const path = `/recipes/${recipe.id}`;
    const draftRecipe = await json<RecipeDetail>(call(path, "PATCH", { ...recipeBody, state: "DRAFT", expectedRevision: 1 }), 200);
    assert.equal(draftRecipe.published!.id, version);
    const newRecipe = await json<RecipeDetail>(call(path, "PATCH", { ...recipeBody, servings: "2", state: "ACTIVE", expectedRevision: 2 }), 200);
    const current = await json<Week>(call(weekQuery), 200);
    assert.equal(current.days[0].actualKcal, "108.000000");
    assert.equal(current.days[0].projectedKcal, "396.000000");
    assert.equal(current.items.find(({ id }) => id === lunch.id)?.logged, true);
    assert.ok(current.items.every(({ recipeVersionId }) => recipeVersionId === version));
    const history = await json<Week>(call(`${weekQuery}&revision=1`), 200);
    assert.equal(history.revision, 1);
    assert.equal(history.historical, true);
    assert.equal(history.items.find(({ id }) => id === dinner.id)?.portions, "1.500000");
    assert.equal(Number((await db("PlanItemHistory").where({ planItemId: dinner.id }).count({ total: "*" }).first())?.total), 1);

    const itemAdd = { ...item, recipeVersionId: newRecipe.published!.id, expectedPlanRevision: 2, requestId: randomUUID() };
    const itemsPath = `/weekly-plans/${plan.id}/items`;
    const [added, addedReplay] = await Promise.all([
      json<Mutation>(call(itemsPath, "POST", itemAdd), 201), json<Mutation>(call(itemsPath, "POST", itemAdd), 201),
    ]);
    assert.deepEqual(addedReplay, added);
    assert.equal(added.planRevision, 3);
    assert.deepEqual(await json<Mutation>(call(itemsPath, "POST", itemAdd), 201), added);
    assert.equal((await json<Failure>(call(itemsPath, "POST", { ...itemAdd, portions: "2" }), 409)).code, "REQUEST_ID_CONFLICT");
    await json<Failure>(call(itemsPath, "POST", { ...itemAdd, expectedPlanRevision: 3, requestId: randomUUID(), recipeVersionId: version }), 404);

    await db.raw("CREATE TRIGGER TestRejectItemUpdate BEFORE UPDATE ON PlanItems FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'test rollback'");
    try {
      await json<Failure>(call(itemPath, "PATCH", { recipeVersionId: newRecipe.published!.id, portions: "2", expectedPlanRevision: 3 }), 500);
    } finally { await db.raw("DROP TRIGGER TestRejectItemUpdate"); }
    assert.equal((await json<Week>(call(weekQuery), 200)).revision, 3);
    assert.equal(Number((await db("PlanItemHistory").where({ planItemId: dinner.id }).count({ total: "*" }).first())?.total), 1);

    const removed = await json<Mutation>(call(`${itemPath}?expectedPlanRevision=3`, "DELETE"), 200);
    assert.equal(removed.planRevision, 4);
    assert.equal((await json<Week>(call(weekQuery), 200)).items.length, 2);
    assert.ok((await json<Week>(call(`${weekQuery}&revision=3`), 200)).items.some(({ id }) => id === dinner.id));

    const concurrentDraft = await json<{ draftId: string }>(call(`/plan-items/${added.planItemId}/meal-draft`, "POST",
      { expectedPlanRevision: 4, requestId: randomUUID() }), 201);
    const [write, confirm] = await Promise.all([
      call(`/plan-items/${added.planItemId}`, "PATCH", {
        expectedPlanRevision: 4, recipeVersionId: newRecipe.published!.id, portions: "2",
      }),
      call(`/dev/meal-drafts/${concurrentDraft.draftId}/confirm`, "POST", { portions: "1" }),
    ]);
    assert.ok((write.status === 200 && confirm.status === 409) || (write.status === 409 && confirm.status === 204));
    const afterRace = await json<Week>(call(weekQuery), 200);
    assert.equal(afterRace.revision, write.ok ? 5 : 4);
    assert.equal(afterRace.items.find(({ id }) => id === added.planItemId)?.logged, confirm.ok);

    type ShoppingItem = { id: string; foodId: string; name: string; unit: string; computedQty: string; overrideQty: string | null; previousComputedQty: string | null;
      status: string; contributions: { planItemId: string; recipeTitle: string }[] };
    type ShoppingList = { id: string | null; planRevision: number; revision: number; state: string; items: ShoppingItem[] };
    const shoppingPath = `/weekly-plans/${plan.id}/shopping-list`;
    const beforeRefresh = await json<ShoppingList>(call(shoppingPath), 200);
    assert.equal(beforeRefresh.state, "STALE");
    const synced = await json<ShoppingList>(call(`${shoppingPath}/refresh`, "POST", { expectedPlanRevision: afterRace.revision }), 200);
    assert.equal(synced.state, "CURRENT");
    const egg = synced.items.find(({ name }) => name.includes("Trứng"))!;
    assert.ok(egg.contributions.length > 0);
    const bought = await json<{ computedQty: string; overrideQty: string; status: string; listRevision: number }>(
      call(`/shopping-items/${egg.id}`, "PATCH", { expectedListRevision: synced.revision, overrideQty: "6", status: "PURCHASED" }), 200);
    assert.equal(bought.computedQty, egg.computedQty);
    assert.equal(bought.overrideQty, "6.000000");
    assert.equal(bought.status, "PURCHASED");
    const snack = { date: monday, mealType: "SNACK", recipeVersionId: newRecipe.published!.id, portions: "1",
      expectedPlanRevision: afterRace.revision, requestId: randomUUID() };
    await json<Mutation>(call(`/weekly-plans/${plan.id}/items`, "POST", snack), 201);
    const staleEdit = await json<Failure>(call(`/shopping-items/${egg.id}`, "PATCH", {
      expectedListRevision: bought.listRevision, status: "PENDING",
    }), 409);
    assert.equal(staleEdit.code, "SHOPPING_LIST_STALE");
    const refreshed = await json<ShoppingList>(call(`${shoppingPath}/refresh`, "POST", { expectedPlanRevision: afterRace.revision + 1 }), 200);
    const reviewedEgg = refreshed.items.find(({ id }) => id === egg.id)!;
    assert.equal(reviewedEgg.status, "NEEDS_REVIEW");
    assert.equal(reviewedEgg.overrideQty, "6.000000");
    assert.equal(reviewedEgg.contributions.length, 3);
    assert.equal((await json<Failure>(call(`/shopping-items/${egg.id}`, "PATCH", {
      expectedListRevision: refreshed.revision, status: "PENDING",
    }, other), 404)).code, "NOT_FOUND");

    // C3-03/05/06/07: no-op refresh, explicit review, optimistic edits and refresh/edit races.
    await json<Failure>(call(shoppingPath, "GET", undefined, other), 404);
    await json<Failure>(call(`${shoppingPath}/refresh`, "POST", { expectedPlanRevision: afterRace.revision + 1 }, other), 404);
    assert.deepEqual(await json<ShoppingList>(call(`${shoppingPath}/refresh`, "POST", {
      expectedPlanRevision: afterRace.revision + 1,
    }), 200), refreshed);
    assert.equal((await json<Failure>(call(`/shopping-items/${egg.id}`, "PATCH", {
      expectedListRevision: refreshed.revision, overrideQty: "7",
    }), 409)).code, "SHOPPING_REVIEW_REQUIRED");
    for (const invalid of ["-1", "NaN", "1000000000000", "0.0000001", 5]) {
      await json<Failure>(call(`/shopping-items/${egg.id}`, "PATCH", {
        expectedListRevision: refreshed.revision, overrideQty: invalid, status: "PENDING",
      }), 422);
    }
    const acknowledged = await json<{ listRevision: number; overrideQty: null; status: string }>(call(`/shopping-items/${egg.id}`, "PATCH", {
      expectedListRevision: refreshed.revision, overrideQty: null, status: "PENDING",
    }), 200);
    assert.equal(acknowledged.overrideQty, null);
    assert.equal(acknowledged.status, "PENDING");
    const edits = await Promise.all(["5", "7"].map((overrideQty) => call(`/shopping-items/${egg.id}`, "PATCH", {
      expectedListRevision: acknowledged.listRevision, overrideQty, status: "PURCHASED",
    })));
    assert.deepEqual(edits.map(({ status }) => status).sort(), [200, 409]);
    const winningEdit = await edits.find(({ ok }) => ok)!.json() as { listRevision: number; overrideQty: string };
    const losingEdit = await edits.find(({ ok }) => !ok)!.json() as Failure;
    assert.equal(losingEdit.code, "SHOPPING_LIST_REVISION_CONFLICT");
    assert.equal(losingEdit.currentRevision, winningEdit.listRevision);
    const [parallelRefresh, parallelEdit] = await Promise.all([
      json<ShoppingList>(call(`${shoppingPath}/refresh`, "POST", { expectedPlanRevision: afterRace.revision + 1 }), 200),
      json<{ listRevision: number }>(call(`/shopping-items/${egg.id}`, "PATCH", {
        expectedListRevision: winningEdit.listRevision, overrideQty: "8", status: "PURCHASED",
      }), 200),
    ]);
    assert.ok([winningEdit.listRevision, parallelEdit.listRevision].includes(parallelRefresh.revision));
    const afterParallel = await json<ShoppingList>(call(shoppingPath), 200);
    assert.equal(afterParallel.revision, parallelEdit.listRevision);
    assert.equal(afterParallel.items.find(({ id }) => id === egg.id)!.overrideQty, "8.000000");
    assert.equal(afterParallel.items.find(({ id }) => id === egg.id)!.status, "PURCHASED");
    assert.deepEqual(await json<ShoppingList>(call(`${shoppingPath}/refresh`, "POST", {
      expectedPlanRevision: afterRace.revision + 1,
    }), 200), afterParallel);

    // C3-01/04/08/09: normalized grouping, unrelated changes, archive and restore.
    async function riceRecipe(amount: string, unit: string) {
      return json<RecipeDetail>(call("/recipes", "POST", {
        title: `C3 ${amount} ${unit}`, servings: "1", mealTypes: [], state: "ACTIVE", requestId: randomUUID(),
        ingredients: [{ foodId: demoFoodIds.rice, amount, unit }],
      }), 201);
    }
    const rice150 = await riceRecipe("150", "g");
    const rice200 = await riceRecipe("0.2", "kg");
    const groupWeek = "2026-12-07";
    const groupPlan = await json<Result>(call("/weekly-plans", "POST", {
      weekStart: groupWeek, requestId: randomUUID(), items: [
        { date: groupWeek, mealType: "LUNCH", recipeVersionId: rice150.published!.id, portions: "1" },
        { date: groupWeek, mealType: "DINNER", recipeVersionId: rice200.published!.id, portions: "1" },
        { date: groupWeek, mealType: "BREAKFAST", recipeVersionId: newRecipe.published!.id, portions: "1" },
      ],
    }), 201);
    const groupedPath = `/weekly-plans/${groupPlan.plan.id}/shopping-list`;
    const groupRefresh = (revision: number) => json<ShoppingList>(call(`${groupedPath}/refresh`, "POST", { expectedPlanRevision: revision }), 200);
    const grouped = await groupRefresh(1);
    assert.equal(grouped.items.length, 2);
    assert.equal(grouped.id, grouped.id!.toLowerCase());
    const rice = grouped.items.find(({ foodId }) => foodId === demoFoodIds.rice)!;
    assert.equal(rice.computedQty, "350.000000");
    assert.equal(rice.unit, "g");
    assert.equal(rice.contributions.length, 2);
    await json(call(`/shopping-items/${rice.id}`, "PATCH", {
      expectedListRevision: grouped.revision, overrideQty: "500", status: "PURCHASED",
    }), 200);
    const rice150Item = groupPlan.items.find(({ recipeVersionId }) => recipeVersionId === rice150.published!.id)!;
    const rice200Item = groupPlan.items.find(({ recipeVersionId }) => recipeVersionId === rice200.published!.id)!;
    const groupedEggItem = groupPlan.items.find(({ recipeVersionId }) => recipeVersionId === newRecipe.published!.id)!;
    await json<Mutation>(call(`/plan-items/${groupedEggItem.id}`, "PATCH", {
      expectedPlanRevision: 1, recipeVersionId: newRecipe.published!.id, portions: "2",
    }), 200);
    assert.equal((await json<Failure>(call(`${groupedPath}/refresh`, "POST", { expectedPlanRevision: 1 }), 409)).code, "PLAN_REVISION_CONFLICT");
    const unrelatedRefresh = await groupRefresh(2);
    const untouchedRice = unrelatedRefresh.items.find(({ id }) => id === rice.id)!;
    assert.equal(untouchedRice.status, "PURCHASED");
    assert.equal(untouchedRice.overrideQty, "500.000000");
    assert.equal(untouchedRice.computedQty, "350.000000");
    await json<Mutation>(call(`/plan-items/${rice200Item.id}?expectedPlanRevision=2`, "DELETE"), 200);
    const lessRice = await groupRefresh(3);
    const reducedRice = lessRice.items.find(({ id }) => id === rice.id)!;
    assert.equal(reducedRice.status, "NEEDS_REVIEW");
    assert.equal(reducedRice.computedQty, "150.000000");
    assert.equal(reducedRice.previousComputedQty, "350.000000");
    assert.equal(reducedRice.overrideQty, "500.000000");
    await json<Mutation>(call(`/plan-items/${rice150Item.id}?expectedPlanRevision=3`, "DELETE"), 200);
    const archived = await groupRefresh(4);
    const archivedRice = archived.items.find(({ id }) => id === rice.id)!;
    assert.equal(archivedRice.status, "ARCHIVED");
    assert.equal(archivedRice.computedQty, "0.000000");
    assert.equal(archivedRice.overrideQty, "500.000000");
    assert.deepEqual(archivedRice.contributions, []);
    assert.equal((await json<Failure>(call(`/shopping-items/${rice.id}`, "PATCH", {
      expectedListRevision: archived.revision, status: "PURCHASED",
    }), 409)).code, "SHOPPING_ITEM_ARCHIVED");
    await json<Mutation>(call(`/weekly-plans/${groupPlan.plan.id}/items`, "POST", {
      date: groupWeek, mealType: "LUNCH", recipeVersionId: rice150.published!.id, portions: "1",
      expectedPlanRevision: 4, requestId: randomUUID(),
    }), 201);
    const restored = await groupRefresh(5);
    const restoredRice = restored.items.find(({ id }) => id === rice.id)!;
    assert.equal(restoredRice.status, "NEEDS_REVIEW");
    assert.equal(restoredRice.computedQty, "150.000000");
    assert.equal(restoredRice.overrideQty, "500.000000");

    // A failure after list revision advances must roll back both the item and list.
    await db.raw("CREATE TRIGGER TestRejectShoppingUpdate BEFORE UPDATE ON ShoppingItems FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'test rollback'");
    try {
      await json<Failure>(call(`/shopping-items/${rice.id}`, "PATCH", {
        expectedListRevision: restored.revision, overrideQty: null, status: "PENDING",
      }), 500);
    } finally { await db.raw("DROP TRIGGER TestRejectShoppingUpdate"); }
    assert.deepEqual(await json<ShoppingList>(call(groupedPath), 200), restored);

    const restoredWeek = await json<Week>(call(`/weekly-plans?week=${groupWeek}`), 200);
    const restoredPlanItem = restoredWeek.items.find(({ recipeVersionId }) => recipeVersionId === rice150.published!.id)!;
    const [oldRefresh, planChange] = await Promise.all([
      call(`${groupedPath}/refresh`, "POST", { expectedPlanRevision: 5 }),
      call(`/plan-items/${restoredPlanItem.id}`, "PATCH", {
        expectedPlanRevision: 5, recipeVersionId: rice150.published!.id, portions: "2",
      }),
    ]);
    assert.equal(planChange.status, 200);
    assert.ok([200, 409].includes(oldRefresh.status));
    const afterPlanRace = await json<ShoppingList>(call(groupedPath), 200);
    assert.equal(afterPlanRace.planRevision, 6);
    assert.equal(afterPlanRace.state, "STALE");
    assert.equal(afterPlanRace.items.find(({ id }) => id === rice.id)!.computedQty, "150.000000");
    const newSource = await groupRefresh(6);
    assert.equal(newSource.items.find(({ id }) => id === rice.id)!.computedQty, "300.000000");

  } finally {
    try {
      if (server) await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
      if (migrated) {
        await db.migrate.rollback(migrations);
        assert.equal(await db.schema.hasTable("WeeklyPlans"), false);
        assert.equal(await db.schema.hasTable("ShoppingLists"), false);
        assert.equal(await db.schema.hasTable("ShoppingItems"), false);
      }
    } finally {
      await db.destroy();
    }
  }
});
