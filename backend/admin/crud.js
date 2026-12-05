import { gmailEmail } from "../account/src/email-verification.js";
import { z } from "zod";
import { AccountError, parse, stamp, uid } from "../account/src/common.js";
import { hashPassword } from "../account/src/auth.js";
import { createAdapters } from "../planning/src/integration/group-adapters.ts";
import { nutritionFoodUuid } from "../planning/src/integration/plan-meals.ts";
import { RecipeRepository } from "../planning/src/modules/recipes/recipe-repository.ts";
import { RecipeService } from "../planning/src/modules/recipes/recipe-service.ts";
import { previewInput } from "../planning/src/modules/recipes/recipe-input.ts";
import { HttpError } from "../planning/src/http-error.ts";

const reason = z.string().trim().min(5).max(500);
const revision = z.number().int().positive();
const id32 = z.string().regex(/^[a-f0-9]{32}$/);
const numericId = z.coerce.number().int().positive().safe();
const exerciseId = z.string().regex(/^[a-z][a-z0-9_]{1,63}$/);
const email = gmailEmail;
const recipeInput = previewInput.extend({ state: z.enum(["ACTIVE", "DRAFT"]), revision: revision.optional(), reason });
const publicOwner = "00000000-0000-4000-8000-000000000000";

export function mountCrud(router, db, auth, { adminWrite, audit }) {
  router.post("/users", async (req, res) => {
    const input = parse(z.strictObject({ email, name: z.string().trim().min(1).max(100), password: z.string().min(10).max(128),
      role: z.enum(["member", "admin"]), is_active: z.boolean(), reason }), req.body);
    const password = await hashPassword(input.password);
    const prepared = await adminWrite(db, auth, req, async (trx, actor) => {
      const result = await auth.verification.prepare(trx, input, password, { strictNew: true, role: input.role, is_active: input.is_active, name: input.name });
      await audit(trx, actor, "user.create", result.id, { email: input.email, name: input.name, role: input.role, is_active: input.is_active, verification_required: true, reason: input.reason });
      return result;
    });
    await auth.verification.send(prepared);
    res.status(201).json({ id: prepared.id, ...auth.verification.reply(prepared) });
  });
  router.delete("/users/:id", async (req, res) => {
    const id = parse(id32, req.params.id), input = parse(z.strictObject({ revision, reason }), req.body);
    await adminWrite(db, auth, req, async (trx, actor) => {
      const row = await trx("users").where({ id }).forUpdate().first();
      if (!row) throw new AccountError(404, "Không tìm thấy tài khoản.");
      if (row.revision !== input.revision) throw new AccountError(409, "Tài khoản vừa thay đổi. Hãy tải lại.");
      if (id === actor) throw new AccountError(409, "Không thể tự xóa tài khoản quản trị đang sử dụng.");
      if (row.role === "admin" && row.is_active && !await trx("users").where({ role: "admin", is_active: 1 }).whereNot({ id }).first("id")) throw new AccountError(409, "Phải giữ ít nhất một admin hoạt động.");
      await trx("users").where({ id }).update({ is_active: 0, revision: row.revision + 1 });
      await trx("sessions").where({ user_id: id }).whereNull("revoked").update({ revoked: stamp() });
      await audit(trx, actor, "user.delete", id, { soft_delete: true, reason: input.reason });
    }); res.status(204).end();
  });
  router.delete("/foods/:id", async (req, res) => {
    const id = parse(numericId, req.params.id), input = parse(z.strictObject({ revision, reason }), req.body);
    await adminWrite(db, auth, req, async (trx, actor) => {
      const row = await trx("foods").where({ id }).whereNull("owner_id").forUpdate().first();
      if (!row) throw new AccountError(404, "Không tìm thấy thực phẩm dùng chung.");
      if (row.revision !== input.revision) throw new AccountError(409, "Thực phẩm vừa thay đổi. Hãy tải lại.");
      await trx("foods").where({ id }).update({ is_active: 0, revision: row.revision + 1 });
      await audit(trx, actor, "food.delete", id, { soft_delete: true, reason: input.reason });
    }); res.status(204).end();
  });
  router.post("/exercises", async (req, res) => {
    const input = parse(z.strictObject({ code: exerciseId, name: z.string().trim().min(1).max(120), instructions: z.string().trim().min(1).max(5000),
      measurement_mode: z.enum(["REPS", "DURATION", "CONTINUOUS_DURATION"]), is_active: z.boolean(), display_order: z.number().int().min(0).max(10000), reason }), req.body);
    await adminWrite(db, auth, req, async (trx, actor) => {
      const { reason: why, ...values } = input;
      await trx("exercise_types").insert({ ...values, id: input.code });
      await audit(trx, actor, "exercise.create", input.code, { ...values, reason: why });
    }); res.status(201).json({ id: input.code });
  });
  router.delete("/exercises/:id", async (req, res) => {
    const id = parse(z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/), req.params.id);
    const input = parse(z.strictObject({ previous: z.string().min(1).max(10000), reason }), req.body);
    await adminWrite(db, auth, req, async (trx, actor) => {
      const row = await trx("exercise_types").where({ id }).forUpdate().first();
      if (!row) throw new AccountError(404, "Không tìm thấy bài tập.");
      if (JSON.stringify([row.name, row.instructions, !!row.is_active, row.display_order]) !== input.previous) throw new AccountError(409, "Bài tập vừa thay đổi. Hãy tải lại.");
      await trx("exercise_types").where({ id }).update({ is_active: 0 });
      await audit(trx, actor, "exercise.delete", id, { soft_delete: true, reason: input.reason });
    }); res.status(204).end();
  });
  router.get("/recipe-foods", async (req, res) => {
    const input = parse(z.object({ q: z.string().trim().max(100).default(""), page: z.coerce.number().int().min(1).max(100000).default(1) }), req.query);
    const foods = await db("foods").whereNull("owner_id").where({ is_active: 1 }).where("name", "like", `%${input.q}%`).orderBy("name").orderBy("id").limit(50).offset((input.page - 1) * 50);
    const items = [];
    for (const row of foods) items.push({ id: nutritionFoodUuid(row.id), name: row.name,
      units: ["g", ...(await db("food_servings").where({ food_id: row.id }).orderBy("id").pluck("name"))] });
    res.json({ items, page: input.page, has_more: foods.length === 50 });
  });
  async function saveRecipe(req, res) {
    const id = req.params.id ? parse(z.uuid(), req.params.id) : null, input = parse(recipeInput, req.body);
    try {
      const result = await adminWrite(db, auth, req, async (trx, actor) => {
        const row = id ? await trx("Recipes").where({ id }).forUpdate().first() : null;
        if (id && !row) throw new AccountError(404, "Không tìm thấy công thức.");
        const catalog = createAdapters(trx).foods;
        const service = new RecipeService(new RecipeRepository(trx), catalog);
        const { reason: why, revision: expected, ...values } = input;
        // New recipes are public system content; existing ownership is retained.
        const result = await service.saveManaged(trx, row?.ownerId ?? publicOwner, id, expected, values);
        await audit(trx, actor, id ? "recipe.update" : "recipe.create", result.id, { state: input.state, revision: result.revision, reason: why });
        return result;
      }); res.status(id ? 200 : 201).json(result);
    } catch (error) {
      if (error instanceof HttpError) throw new AccountError(error.status, error.message, error.errors ?? []);
      throw error;
    }
  }
  router.post("/recipes", saveRecipe); router.put("/recipes/:id", saveRecipe);
  for (const restoring of [false, true]) {
    const handler = async (req, res) => {
      const id = parse(z.uuid(), req.params.id), input = parse(z.strictObject({ revision, reason }), req.body);
      await adminWrite(db, auth, req, async (trx, actor) => {
        const row = await trx("Recipes").where({ id }).forUpdate().first();
        if (!row) throw new AccountError(404, "Không tìm thấy công thức.");
        if (row.revision !== input.revision || !!row.archivedAt !== restoring) throw new AccountError(409, "Công thức đã thay đổi. Hãy tải lại.");
        await trx("Recipes").where({ id }).update({ archivedAt: restoring ? null : trx.fn.now(3), updatedAt: trx.fn.now(3), revision: row.revision + 1 });
        await audit(trx, actor, restoring ? "recipe.restore" : "recipe.delete", id, { soft_delete: !restoring, reason: input.reason });
      }); res.status(204).end();
    };
    if (restoring) router.post("/recipes/:id/restore", handler);
    else router.delete("/recipes/:id", handler);
  }
}
