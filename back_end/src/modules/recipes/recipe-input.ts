import { z } from "zod";
import { HttpError } from "../../http-error.ts";

export const uuid = z.uuid().transform((value) => value.toLowerCase());
const text = (length: number) => z.string().trim().max(length).transform((value) => value || null);
export const decimalPattern = /^\d{1,12}(?:\.\d{1,6})?$/;
export const positiveDecimal = z.string().trim()
  .refine((value) => decimalPattern.test(value) && /[1-9]/.test(value), {
    message: "Nhập số dương, tối đa 12 chữ số nguyên và 6 chữ số thập phân.",
  });
export const revision = z.number().int().min(1).max(2147483647);
export const sourceToken = z.string().regex(/^[a-f0-9]{64}$/).optional();
const ingredient = z.strictObject({
  foodId: uuid,
  displayName: text(150).nullish().transform((value) => value ?? null),
  amount: positiveDecimal,
  unit: z.string().trim().min(1).max(24),
});

const recipeFields = {
  title: text(150).nullish().transform((value) => value ?? null),
  servings: positiveDecimal.nullish().transform((value) => value ?? null),
  instructions: text(4000).nullish().transform((value) => value ?? null),
  mealTypes: z.array(z.enum(["BREAKFAST", "LUNCH", "DINNER", "SNACK"])).max(4).default([])
    .transform((values) => [...new Set(values)].sort()),
  ingredients: z.array(ingredient).max(50).default([]),
};

export const previewInput = z.strictObject(recipeFields);
export const createInput = z.strictObject({
  ...recipeFields,
  state: z.enum(["DRAFT", "ACTIVE"]),
  requestId: uuid,
  sourceToken,
});
export const updateInput = z.discriminatedUnion("state", [
  z.strictObject({ ...recipeFields, state: z.literal("DRAFT"), expectedRevision: revision, sourceToken }),
  z.strictObject({ ...recipeFields, state: z.literal("ACTIVE"), expectedRevision: revision, sourceToken }),
  z.strictObject({ state: z.literal("ARCHIVED"), expectedRevision: revision }),
]);
export const listInput = z.strictObject({
  q: z.string().trim().max(150).default(""),
  scope: z.enum(["all", "mine", "system"]).default("all"),
  status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(12),
});
export const foodsInput = z.strictObject({
  q: z.string().trim().max(150).default(""),
});

export type RecipeInput = z.infer<typeof previewInput>;
export type CreateRecipeInput = z.infer<typeof createInput>;
export type UpdateRecipeInput = z.infer<typeof updateInput>;
export type ListRecipesInput = z.infer<typeof listInput>;

export function validate<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw new HttpError(422, "VALIDATION_ERROR", "Dữ liệu không hợp lệ.", {
    errors: result.error.issues.map((issue) => ({
      field: issue.path.reduce<string>((field, key) => typeof key === "number"
        ? `${field}[${key}]` : field ? `${field}.${String(key)}` : String(key), "") || "body",
      code: issue.code,
      message: issue.message,
    })),
  });
}
