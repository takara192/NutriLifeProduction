import { HttpError } from "../../http-error.ts";
import type { Knex } from "knex";
import type { FoodCatalogReader } from "./food-reader.ts";
import type { CreateRecipeInput, RecipeInput, UpdateRecipeInput } from "./recipe-input.ts";
import { calculateRecipeNutrition, hashJson } from "./recipe-nutrition.ts";
import type { RecipeRepository } from "./recipe-repository.ts";

export class RecipeService {
  private readonly repository: RecipeRepository;
  private readonly catalog: FoodCatalogReader;

  constructor(repository: RecipeRepository, catalog: FoodCatalogReader) {
    this.repository = repository;
    this.catalog = catalog;
  }

  preview(userId: string, input: RecipeInput) {
    return calculateRecipeNutrition(this.catalog, userId, input);
  }

  private async prepare(userId: string, input: RecipeInput & { state: "DRAFT" | "ACTIVE"; sourceToken?: string }, trx: Knex.Transaction) {
    const preview = await calculateRecipeNutrition(this.catalog, userId, input, trx);
    const unavailable = preview.issues.filter(({ code }) => code === "FOOD_UNAVAILABLE");
    if (unavailable.length) {
      throw new HttpError(422, "VALIDATION_ERROR", "Kiểm tra lại nguyên liệu.", { errors: unavailable });
    }
    if (input.state === "ACTIVE" && input.sourceToken && input.sourceToken !== preview.sourceToken) {
      throw new HttpError(409, "RECIPE_SOURCE_STALE", "Dữ liệu đã thay đổi. Hãy xem trước lại trước khi công bố.");
    }
    if (input.state === "ACTIVE" && !preview.canPublish) {
      throw new HttpError(422, "VALIDATION_ERROR", "Công thức chưa đủ dữ liệu để công bố.", { errors: preview.issues });
    }
    return { state: input.state, input, preview };
  }

  async create(userId: string, input: CreateRecipeInput) {
    const { requestId, ...payload } = input;
    const request = { ownerId: userId, requestId, payloadHash: hashJson(payload) };
    return this.repository.create(request, (trx) => this.prepare(userId, payload, trx));
  }

  saveManaged(trx: Knex.Transaction, userId: string, id: string | null, expectedRevision: number | undefined,
    input: RecipeInput & { state: "DRAFT" | "ACTIVE" }) {
    return this.repository.saveManaged(trx, id, expectedRevision, connection => this.prepare(userId, input, connection));
  }

  async update(userId: string, id: string, input: UpdateRecipeInput) {
    await this.repository.assertEditable(userId, id, input.expectedRevision);
    const data = input.state === "ARCHIVED" ? null : (trx: Knex.Transaction) => this.prepare(userId, input, trx);
    return this.repository.update(userId, id, input.expectedRevision, data);
  }
}
