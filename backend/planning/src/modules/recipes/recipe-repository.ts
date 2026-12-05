import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import { decimalColumn, decimalParameter } from "../../../../db/decimal-columns.ts";
import { transaction } from "../../../../db/transaction.ts";
import { HttpError, notFound } from "../../http-error.ts";
import type { FoodNutrients } from "./food-reader.ts";
import type { ListRecipesInput, RecipeInput } from "./recipe-input.ts";
import { nutrientKeys } from "./recipe-nutrition.ts";
import type { CalculatedIngredient, RecipePreview } from "./recipe-nutrition.ts";

type VersionState = "ACTIVE" | "DRAFT";
type RecipeState = VersionState | "ARCHIVED";
type PersistedPreview = Omit<RecipePreview, "totals" | "ingredients">;

interface RecipeRow {
  id: string;
  ownerId: string | null;
  revision: number;
  publishedVersionId: string | null;
  draftVersionId: string | null;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
}

export interface RecipeVersion {
  id: string;
  version: number;
  createdAt: string;
  state: VersionState;
  title: string | null;
  servings: string | null;
  instructions: string | null;
  mealTypes: RecipeInput["mealTypes"];
  ingredients: (CalculatedIngredient & { id: string })[];
  preview: PersistedPreview & { totals: FoodNutrients };
}

export type PlanningRecipe = RecipeVersion & { recipeId: string };

interface VersionRow extends FoodNutrients {
  id: string;
  version: number;
  createdAt: Date;
  state: VersionState;
  title: string | null;
  servings: string | null;
  instructions: string | null;
  mealTypesJson: string;
  previewJson: string;
}

interface IngredientRow extends Omit<CalculatedIngredient, "foodSnapshot"> {
  id: string;
  foodSnapshotJson: string;
}

export interface RecipeSummary {
  id: string;
  state: RecipeState;
  title: string | null;
  servings: string | null;
  energyKcalPerServing: string | null;
  revision: number;
  publishedVersionId: string | null;
  hasDraft: boolean;
  isSystem: boolean;
  canEdit: boolean;
  updatedAt: string;
}

export interface RecipeDetail extends Omit<RecipeSummary, "title" | "servings" | "energyKcalPerServing"> {
  published: RecipeVersion | null;
  draft: RecipeVersion | null;
}

interface CreateRequest {
  ownerId: string;
  requestId: string;
  payloadHash: string;
}

interface VersionWrite {
  state: VersionState;
  input: RecipeInput;
  preview: RecipePreview;
}

type PrepareVersion = VersionWrite | ((trx: Knex.Transaction) => Promise<VersionWrite>);

function metadata(row: RecipeRow) {
  const state: RecipeState = row.archivedAt ? "ARCHIVED" : row.publishedVersionId ? "ACTIVE" : "DRAFT";
  return {
    id: row.id.toLowerCase(), state, revision: row.revision, publishedVersionId: row.publishedVersionId?.toLowerCase() ?? null,
    hasDraft: !row.archivedAt && row.draftVersionId !== null,
    isSystem: row.ownerId === null,
    canEdit: row.ownerId !== null && !row.archivedAt,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function revisionError(row: RecipeRow) {
  return new HttpError(409, "RECIPE_REVISION_CONFLICT", "Công thức đã thay đổi. Hãy tải lại trước khi lưu.", {
    currentRevision: row.revision,
  });
}

export class RecipeRepository {
  private readonly db: Knex;

  constructor(db: Knex) {
    this.db = db;
  }

  async list(userId: string, options: ListRecipesInput): Promise<{ items: RecipeSummary[]; total: number }> {
    const query = this.db({ r: "Recipes" })
      .leftJoin({ p: "RecipeVersions" }, "p.id", "r.publishedVersionId")
      .leftJoin({ d: "RecipeVersions" }, "d.id", "r.draftVersionId");

    if (options.scope === "mine") query.where("r.ownerId", userId);
    else if (options.scope === "system") query.whereNull("r.ownerId").whereNotNull("r.publishedVersionId");
    else query.where((builder) => builder.where("r.ownerId", userId)
      .orWhere((system) => system.whereNull("r.ownerId").whereNotNull("r.publishedVersionId")));

    if (options.status === "ARCHIVED") query.whereNotNull("r.archivedAt");
    if (options.status === "ACTIVE") query.whereNull("r.archivedAt").whereNotNull("r.publishedVersionId");
    if (options.status === "DRAFT") query.whereNull("r.archivedAt").whereNotNull("r.draftVersionId");
    const selectedColumn = (column: string) => options.status === "DRAFT"
      ? this.db.raw("??", [`d.${column}`])
      : this.db.raw("CASE WHEN r.publishedVersionId IS NOT NULL THEN ?? ELSE ?? END", [`p.${column}`, `d.${column}`]);
    if (options.q) {
      const literal = options.q.replace(/[!%_]/g, "!$&");
      query.whereRaw("LOWER(?) LIKE LOWER(?) ESCAPE '!'", [selectedColumn("title"), `%${literal}%`]);
    }

    type ListRow = RecipeRow & { title: string | null; servings: string | null; energyKcalPerServing: string | null };
    const [count, rows] = await Promise.all([
      query.clone().count<{ total: number }[]>({ total: "r.id" }).first(),
      query.select<ListRow[]>("r.*",
        this.db.raw("? AS title", [selectedColumn("title")]),
        this.db.raw("CAST(? AS CHAR) AS servings", [selectedColumn("servings")]),
        this.db.raw("NULLIF(JSON_UNQUOTE(JSON_EXTRACT(?, '$.perServing.energyKcal')), 'null') AS energyKcalPerServing", [selectedColumn("previewJson")]),
      ).orderBy([{ column: "r.updatedAt", order: "desc" }, { column: "r.id", order: "asc" }])
        .offset((options.page - 1) * options.pageSize).limit(options.pageSize),
    ]);
    return { total: Number(count?.total ?? 0), items: rows.map((row) => ({
      ...metadata(row), title: row.title, servings: row.servings, energyKcalPerServing: row.energyKcalPerServing,
    })) };
  }

  private visibleRecipe(db: Knex, userId: string, id: string) {
    return db<RecipeRow>("Recipes").where({ id }).andWhere((visible) => visible.where({ ownerId: userId })
      .orWhere((system) => system.whereNull("ownerId").whereNotNull("publishedVersionId"))).first();
  }

  async get(userId: string, id: string, db = this.db): Promise<RecipeDetail> {
    const row = await this.visibleRecipe(db, userId, id);
    if (!row) throw notFound();
    const [published, draft] = await Promise.all([
      row.publishedVersionId ? this.readVersion(db, id, row.publishedVersionId) : null,
      row.ownerId?.toLowerCase() === userId.toLowerCase() && row.draftVersionId ? this.readVersion(db, id, row.draftVersionId) : null,
    ]);
    return { ...metadata(row), published, draft };
  }

  async getVersion(userId: string, id: string, versionId: string, db = this.db): Promise<RecipeVersion> {
    const row = await this.visibleRecipe(db, userId, id);
    if (!row) throw notFound();
    const version = await this.readVersion(db, id, versionId);
    if (row.ownerId === null && version.state !== "ACTIVE") throw notFound();
    return version;
  }

  private async readVersion(db: Knex, recipeId: string, id: string): Promise<RecipeVersion> {
    const row = await db("RecipeVersions").where({ recipeId, id }).select<VersionRow[]>(
      "id", "version", "state", "title", "instructions", "mealTypesJson", "previewJson", "createdAt",
      decimalColumn(db, "servings"), ...nutrientKeys.map((key) => decimalColumn(db, key)),
    ).first<VersionRow>();
    if (!row) throw notFound();
    const ingredients = await this.readIngredients(db, [id]);
    return this.mapVersion(row, ingredients.get(id.toLowerCase()) ?? []);
  }

  async listPublishedForPlanning(userId: string, db = this.db, versionIds?: readonly string[]): Promise<PlanningRecipe[]> {
    // Hold the publication pointers through the write when a plan is being confirmed.
    const query = db.from({ r: "Recipes" })
      .join({ v: "RecipeVersions" }, "v.id", "r.publishedVersionId")
      .whereNull("r.archivedAt").where("v.state", "ACTIVE")
      .where((visible) => visible.where("r.ownerId", userId).orWhereNull("r.ownerId"));
    if (versionIds) query.whereIn("v.id", versionIds);
    if (db.isTransaction) query.forShare();
    const rows = await query.select<(VersionRow & { recipeId: string })[]>(
      "v.id", "v.recipeId", "v.version", "v.state", "v.title", "v.instructions", "v.mealTypesJson", "v.previewJson", "v.createdAt",
      decimalColumn(db, "v.servings", "servings"), ...nutrientKeys.map((key) => decimalColumn(db, `v.${key}`, key)),
    ).orderBy("v.id");
    const ingredients = await this.readIngredients(db, rows.map(({ id }) => id));
    return rows.map((row) => ({
      ...this.mapVersion(row, ingredients.get(row.id.toLowerCase()) ?? []), recipeId: row.recipeId.toLowerCase(),
    }));
  }

  private async readIngredients(db: Knex, versionIds: string[]) {
    const groups = new Map<string, RecipeVersion["ingredients"]>();
    // Bound each batch to keep snapshot reads small.
    for (let offset = 0; offset < versionIds.length; offset += 500) {
      const rows = await db("RecipeIngredients").whereIn("versionId", versionIds.slice(offset, offset + 500))
        .select<(IngredientRow & { versionId: string })[]>(
          "versionId", "id", "foodId", "displayName", "unit", "normalizedUnit", "foodSnapshotJson",
          decimalColumn(db, "amount"), decimalColumn(db, "normalizedQty"),
        ).orderBy(["versionId", "position"]);
      for (const { versionId, foodSnapshotJson, ...line } of rows) {
        const key = versionId.toLowerCase();
        const group = groups.get(key) ?? [];
        group.push({ ...line, id: line.id.toLowerCase(), foodId: line.foodId.toLowerCase(), foodSnapshot: JSON.parse(foodSnapshotJson) });
        groups.set(key, group);
      }
    }
    return groups;
  }

  private mapVersion(row: VersionRow, ingredients: RecipeVersion["ingredients"]): RecipeVersion {
    const { energyKcal, proteinG, carbG, fatG } = row;
    return {
      id: row.id.toLowerCase(), version: row.version, createdAt: row.createdAt.toISOString(),
      state: row.state, title: row.title, servings: row.servings,
      instructions: row.instructions, mealTypes: JSON.parse(row.mealTypesJson),
      preview: { ...JSON.parse(row.previewJson), totals: { energyKcal, proteinG, carbG, fatG } },
      ingredients,
    };
  }

  private async writeVersion(db: Knex, recipeId: string, version: number, data: VersionWrite) {
    const id = randomUUID();
    const { input, preview, state } = data;
    const { ingredients, totals, ...previewMetadata } = preview;
    await db("RecipeVersions").insert({
      id, recipeId, version, state, title: input.title, servings: decimalParameter(db, input.servings),
      instructions: input.instructions, mealTypesJson: JSON.stringify(input.mealTypes),
      ...Object.fromEntries(nutrientKeys.map((key) => [key, decimalParameter(db, totals[key])])),
      previewJson: JSON.stringify(previewMetadata),
    });
    if (ingredients.length) {
      await db("RecipeIngredients").insert(ingredients.map(({ foodSnapshot, ...line }, position) => ({
        ...line, id: randomUUID(), versionId: id, position,
        amount: decimalParameter(db, line.amount), normalizedQty: decimalParameter(db, line.normalizedQty),
        foodSnapshotJson: JSON.stringify(foodSnapshot),
      })));
    }
    await db("Recipes").where({ id: recipeId }).update(state === "ACTIVE"
      ? { publishedVersionId: id, draftVersionId: null }
      : { draftVersionId: id });
  }

  async replay(request: CreateRequest, db = this.db): Promise<RecipeDetail | null> {
    const { ownerId, requestId, payloadHash } = request;
    const query = db("RecipeCreateRequests").where({ ownerId, requestId });
    if (db.isTransaction) query.forUpdate();
    const row = await query.first<{ payloadHash: string; responseJson: string | null }>();
    if (!row) return null;
    if (row.payloadHash !== payloadHash) {
      throw new HttpError(409, "REQUEST_ID_CONFLICT", "Mã yêu cầu đã được dùng cho nội dung khác.");
    }
    return row.responseJson ? JSON.parse(row.responseJson) : null;
  }

  async create(request: CreateRequest, prepare: PrepareVersion): Promise<RecipeDetail> {
    return transaction(this.db, async (trx) => {
      // Reserve the key before reading it: concurrent creates wait for the committed response.
      await trx("RecipeCreateRequests").insert({ ...request, responseJson: null })
        .onConflict(["ownerId", "requestId"]).merge(["requestId"]);
      const previous = await this.replay(request, trx);
      if (previous) return previous;
      const data = typeof prepare === "function" ? await prepare(trx) : prepare;
      const id = randomUUID();
      await trx("Recipes").insert({ id, ownerId: request.ownerId, revision: 1 });
      await this.writeVersion(trx, id, 1, data);
      const result = await this.get(request.ownerId, id, trx);
      await trx("RecipeCreateRequests").where({ ownerId: request.ownerId, requestId: request.requestId })
        .update({ responseJson: JSON.stringify(result) });
      return result;
    });
  }

  async assertEditable(userId: string, id: string, expectedRevision: number, db = this.db) {
    const row = await db<RecipeRow>("Recipes").where({ id, ownerId: userId }).first();
    if (!row) throw notFound();
    if (row.revision !== expectedRevision) throw revisionError(row);
    if (row.archivedAt) throw new HttpError(409, "RECIPE_ARCHIVED", "Công thức đã lưu trữ.");
  }

  async update(userId: string, id: string, expectedRevision: number, prepare: PrepareVersion | null): Promise<RecipeDetail> {
    return transaction(this.db, async (trx) => {
      const revision = expectedRevision + 1;
      const changed = await trx("Recipes").where({ id, ownerId: userId, revision: expectedRevision })
        .whereNull("archivedAt").update({
          revision, updatedAt: trx.raw("UTC_TIMESTAMP(3)"),
          ...(prepare ? {} : { archivedAt: trx.raw("UTC_TIMESTAMP(3)") }),
        });
      if (!changed) {
        await this.assertEditable(userId, id, expectedRevision, trx);
        throw new HttpError(409, "RECIPE_REVISION_CONFLICT", "Không thể lưu phiên bản hiện tại.");
      }
      const data = typeof prepare === "function" ? await prepare(trx) : prepare;
      if (data) await this.writeVersion(trx, id, revision, data);
      return this.get(userId, id, trx);
    });
  }

  // Called only after the admin controller has authorized the surrounding transaction.
  async saveManaged(trx: Knex.Transaction, id: string | null, expectedRevision: number | undefined, prepare: PrepareVersion) {
    const current = id ? await trx<RecipeRow>("Recipes").where({ id }).forUpdate().first() : null;
    if (id && !current) throw notFound();
    if (current && (current.revision !== expectedRevision || current.archivedAt)) {
      throw new HttpError(409, "RECIPE_REVISION_CONFLICT", "Công thức đã thay đổi hoặc đang lưu trữ. Hãy tải lại hoặc khôi phục trước.");
    }
    const data = typeof prepare === "function" ? await prepare(trx) : prepare;
    const recipeId = id ?? randomUUID();
    const revision = (current?.revision ?? 0) + 1;
    if (current) await trx("Recipes").where({ id }).update({ revision, updatedAt: trx.fn.now(3) });
    else await trx("Recipes").insert({ id: recipeId, ownerId: null, revision });
    await this.writeVersion(trx, recipeId, revision, data);
    return { id: recipeId, revision };
  }

  async ensureSystemRecipe(id: string, data: VersionWrite): Promise<void> {
    await transaction(this.db, async (trx) => {
      const exists = await trx("Recipes").where({ id }).first("id");
      if (exists) return;
      await trx("Recipes").insert({ id, ownerId: null, revision: 1 });
      await this.writeVersion(trx, id, 1, data);
    });
  }
}
