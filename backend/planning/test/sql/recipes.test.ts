import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:http";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import knex from "knex";
import { createDevelopmentApi } from "../../dev/recipe-api.ts";
import { createDemoFoodCatalog, demoFoodIds } from "../../dev/recipe-catalog.ts";
import { sampleRecipeId, seedDemoRecipes } from "../../dev/seed-recipes.ts";
import { createApp } from "../../src/app.ts";
import { readDatabaseConfig } from "../../../config.ts";
import type { RecipePreview } from "../../src/modules/recipes/recipe-nutrition.ts";
import type { RecipeDetail, RecipeSummary, RecipeVersion } from "../../src/modules/recipes/recipe-repository.ts";

interface ApiFailure {
  code: string;
  currentRevision?: number;
  errors?: { field: string }[];
}

test("C1 API persists isolated, versioned recipes in MySQL and preserves published history", async () => {
  const config = readDatabaseConfig(process.env);
  if (process.env.NODE_ENV !== "test" || !/^NutriMateTest(?:_[a-zA-Z0-9]+)*$/.test(config.connection.database)) {
    throw new Error("C1 integration tests require a dedicated NutriMateTest database.");
  }
  const db = knex(config);
  const migrations = {
    directory: fileURLToPath(new URL("../../../db/migrations/", import.meta.url)),
    loadExtensions: [".ts"], tableName: "knex_migrations_c1_verification",
  };
  let migrated = false;
  let server: Server | undefined;
  try {
    assert.equal(await db.schema.hasTable("Recipes"), false, "Use a clean integration database.");
    await db.migrate.latest(migrations);
    migrated = true;
    await seedDemoRecipes(db);
    await seedDemoRecipes(db);
    let revisionOffset = 0;
    const catalog = createDemoFoodCatalog();
    server = createApp(() => db.raw("SELECT 1"), createDevelopmentApi(db, {
      ...catalog,
      async get(userId, foodId) {
        const item = await catalog.get(userId, foodId);
        return item && { ...item, dataRevision: item.dataRevision + revisionOffset };
      },
    })).listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}/api/v1`;
    const call = (path: string, cookie?: string, method = "GET", data?: unknown) => fetch(base + path, {
      method,
      headers: { ...(cookie ? { cookie } : {}), ...(data === undefined ? {} : { "content-type": "application/json" }) },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    async function json<T>(request: Promise<Response>, status: number): Promise<T> {
      const response = await request;
      const body: unknown = await response.json();
      assert.equal(response.status, status, JSON.stringify(body));
      return body as T;
    }
    async function login(account: "demo1" | "demo2") {
      const response = await call("/dev/session", undefined, "POST", { account });
      assert.equal(response.status, 204);
      const cookie = response.headers.get("set-cookie")?.split(";")[0];
      assert.ok(cookie);
      return cookie;
    }
    const owner = await login("demo1");
    const other = await login("demo2");
    await json<ApiFailure>(call("/recipes"), 401);
    assert.equal((await json<{ total: number }>(call("/recipes?scope=system", other), 200)).total, 2);
    const sample = await json<RecipeDetail>(call(`/recipes/${sampleRecipeId}`, other), 200);
    assert.equal(sample.canEdit, false);
    await json<ApiFailure>(call(`/recipes/${sample.id}`, owner, "PATCH", { state: "ARCHIVED", expectedRevision: 1 }), 404);
    const otherFoods = await json<{ items: { id: string }[] }>(call("/recipe-foods", other), 200);
    assert.ok(otherFoods.items.every((item) => item.id !== demoFoodIds.privateFood));

    const input = { title: "Cơm C1 [thử]", servings: "2", ingredients: [{ foodId: demoFoodIds.rice, amount: "300", unit: "g" }] };
    const before = await json<RecipePreview>(call("/recipe-previews", owner, "POST", input), 200);
    assert.equal(before.perServing.energyKcal, "180.000000");
    assert.equal((await json<{ total: number }>(call("/recipes?scope=mine", owner), 200)).total, 0);
    const invalid = await json<ApiFailure>(call("/recipes", owner, "POST", {
      ...input, servings: "0", state: "ACTIVE", requestId: randomUUID(),
    }), 422);
    assert.equal(invalid.errors?.[0].field, "servings");

    const body = { ...input, state: "ACTIVE", sourceToken: before.sourceToken, requestId: randomUUID() };
    const [created, replay] = await Promise.all([
      json<RecipeDetail>(call("/recipes", owner, "POST", body), 201),
      json<RecipeDetail>(call("/recipes", owner, "POST", body), 201),
    ]);
    assert.deepEqual(created, replay);
    assert.ok(created.published);
    const saved = created.published;
    const path = `/recipes/${created.id}`;
    assert.equal((await json<ApiFailure>(call("/recipes", owner, "POST", { ...body, title: "Khác" }), 409)).code, "REQUEST_ID_CONFLICT");
    await json<ApiFailure>(call(path, other), 404);
    await json<ApiFailure>(call(path, other, "PATCH", { state: "ARCHIVED", expectedRevision: 1 }), 404);
    const identified = await json<{ items: RecipeSummary[]; total: number }>(call(`/recipes?scope=mine&q=${encodeURIComponent("[thử]")}&pageSize=1`, owner), 200);
    assert.deepEqual(identified.items.map(({ id }) => id), [created.id]);
    assert.equal(identified.items[0].energyKcalPerServing, "180.000000");
    const uppercase = await json<{ items: RecipeSummary[] }>(call(`/recipes?q=${encodeURIComponent("[THỬ]")}`, owner), 200);
    assert.deepEqual(uppercase.items.map(({ id }) => id), [created.id]);
    for (const literal of ["%", "_", "!", "\\", "' OR 1=1 --"]) {
      const results = await json<{ items: RecipeSummary[] }>(call(`/recipes?q=${encodeURIComponent(literal)}`, owner), 200);
      assert.deepEqual(results.items, [], `Search must treat ${literal} as literal text.`);
    }

    const incomplete = { ...input, title: "Nháp thiếu hệ số", ingredients: [{ ...input.ingredients[0], unit: "đĩa" }] };
    const partial = await json<RecipePreview>(call("/recipe-previews", owner, "POST", incomplete), 200);
    assert.equal(partial.totals.energyKcal, null);
    assert.ok(partial.issues.some(({ code }) => code === "MISSING_CONVERSION"));
    const draft = await json<RecipeDetail>(call(path, owner, "PATCH", { ...incomplete, state: "DRAFT", expectedRevision: 1 }), 200);
    assert.equal(draft.state, "ACTIVE");
    assert.deepEqual(draft.published, saved);
    assert.equal(draft.draft?.title, "Nháp thiếu hệ số");
    const selectable = await json<{ items: RecipeSummary[] }>(call("/recipes?scope=mine&status=ACTIVE", owner), 200);
    assert.equal(selectable.items[0].publishedVersionId, saved.id);
    const draftList = await json<{ items: RecipeSummary[] }>(call("/recipes?scope=mine&status=DRAFT", owner), 200);
    assert.equal(draftList.items[0].energyKcalPerServing, null);
    await json<ApiFailure>(call(path, owner, "PATCH", { ...incomplete, state: "ACTIVE", expectedRevision: 2 }), 422);

    const revised = { ...input, servings: "3" };
    const revisedPreview = await json<RecipePreview>(call("/recipe-previews", owner, "POST", revised), 200);
    revisionOffset++;
    assert.equal((await json<ApiFailure>(call(path, owner, "PATCH", {
      ...revised, expectedRevision: 2, state: "ACTIVE", sourceToken: revisedPreview.sourceToken,
    }), 409)).code, "RECIPE_SOURCE_STALE");
    const fresh = await json<RecipePreview>(call("/recipe-previews", owner, "POST", revised), 200);
    const operations = await Promise.all([
      call(path, owner, "PATCH", { ...revised, expectedRevision: 2, state: "ACTIVE", sourceToken: fresh.sourceToken }),
      call(path, owner, "PATCH", { ...revised, expectedRevision: 2, state: "ACTIVE", sourceToken: fresh.sourceToken }),
    ]);
    assert.deepEqual(operations.map((response) => response.status).sort(), [200, 409]);
    const updated = await operations.find((response) => response.ok)!.json() as RecipeDetail;
    assert.equal(updated.revision, 3);
    assert.equal(updated.published?.preview.perServing.energyKcal, "120.000000");
    assert.equal(updated.draft, null);
    assert.deepEqual(await json<RecipeVersion>(call(`${path}/versions/${saved.id}`, owner), 200), saved);
    const oldRevision = await json<ApiFailure>(call(path, owner, "PATCH", { state: "ARCHIVED", expectedRevision: 2 }), 409);
    assert.equal(oldRevision.currentRevision, 3);
    const archived = await json<RecipeDetail>(call(path, owner, "PATCH", { state: "ARCHIVED", expectedRevision: 3 }), 200);
    assert.equal(archived.state, "ARCHIVED");
    assert.equal((await json<{ total: number }>(call("/recipes?scope=mine&status=ACTIVE", owner), 200)).total, 0);
    assert.deepEqual(await json<RecipeVersion>(call(`${path}/versions/${saved.id}`, owner), 200), saved);
    assert.deepEqual(await json<RecipeDetail>(call("/recipes", owner, "POST", body), 201), created);
  } finally {
    try {
      if (server) await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
      if (migrated) {
        await db.migrate.rollback(migrations);
        assert.equal(await db.schema.hasTable("Recipes"), false);
      }
    } finally {
      await db.destroy();
    }
  }
});
