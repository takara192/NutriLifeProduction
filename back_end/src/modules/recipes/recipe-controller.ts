import { Router } from "express";
import { requireSession } from "../../auth.ts";
import { notFound } from "../../http-error.ts";
import type { FoodCatalogReader, FoodSnapshot } from "./food-reader.ts";
import { createInput, foodsInput, listInput, previewInput, updateInput, uuid, validate } from "./recipe-input.ts";
import type { RecipeRepository } from "./recipe-repository.ts";
import { RecipeService } from "./recipe-service.ts";

function foodOption({ id, name, baseUnit, servings }: FoodSnapshot<string>) {
  return { id, name, baseUnit, units: [...new Set([...(baseUnit ? [baseUnit] : []), ...servings.map(({ unit }) => unit)])] };
}

export function createRecipeRouter(repository: RecipeRepository, catalog: FoodCatalogReader) {
  const router = Router();
  const service = new RecipeService(repository, catalog);
  router.use(["/recipes", "/recipe-previews", "/recipe-foods"], requireSession);

  router.get("/recipes", async (request, response) => {
    const input = validate(listInput, request.query);
    response.json(await repository.list(request.auth!.userId, input));
  });
  router.get("/recipes/:id", async (request, response) => {
    response.json(await repository.get(request.auth!.userId, validate(uuid, request.params.id)));
  });
  router.get("/recipes/:id/versions/:versionId", async (request, response) => {
    response.json(await repository.getVersion(request.auth!.userId, validate(uuid, request.params.id), validate(uuid, request.params.versionId)));
  });
  router.get("/recipe-foods", async (request, response) => {
    const { q } = validate(foodsInput, request.query);
    const foods = await catalog.search(request.auth!.userId, q, 25);
    response.json({ items: foods.map(foodOption) });
  });
  router.get("/recipe-foods/:id", async (request, response) => {
    const food = await catalog.get(request.auth!.userId, validate(uuid, request.params.id));
    if (!food?.active) throw notFound();
    response.json(foodOption(food));
  });
  router.post("/recipe-previews", async (request, response) => {
    response.json(await service.preview(request.auth!.userId, validate(previewInput, request.body)));
  });
  router.post("/recipes", async (request, response) => {
    const recipe = await service.create(request.auth!.userId, validate(createInput, request.body));
    response.location(`/api/v1/recipes/${recipe.id}`).status(201).json(recipe);
  });
  router.patch("/recipes/:id", async (request, response) => {
    response.json(await service.update(request.auth!.userId, validate(uuid, request.params.id), validate(updateInput, request.body)));
  });

  return router;
}
