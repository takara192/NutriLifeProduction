import { z } from "zod";
import { HttpError } from "../../http-error.ts";
import { positiveDecimal, revision, sourceToken, uuid } from "../recipes/recipe-input.ts";

export const mealType = z.enum(["BREAKFAST", "LUNCH", "DINNER", "SNACK"]);
const localDate = z.iso.date().refine((value) => !value.startsWith("0000"), "Ngày nằm ngoài phạm vi lưu trữ.");
const slot = { date: localDate, mealType };
const choice = { recipeVersionId: uuid, portions: positiveDecimal };
const expected = { expectedPlanRevision: revision };
const planItem = z.strictObject({ ...slot, ...choice });
export const maxPlanItems = 200;
const items = z.array(planItem).max(maxPlanItems);

export const weekQuery = z.strictObject({ week: localDate.optional(), revision: z.coerce.number().pipe(revision).optional() });
export const previewInput = z.strictObject({ weekStart: localDate, items: items.optional() });
export const createPlanInput = z.strictObject({ weekStart: localDate, items: items.min(1), requestId: uuid, sourceToken });
export const addItemInput = z.strictObject({ ...slot, ...choice, ...expected, requestId: uuid, sourceToken });
export const changeItemInput = z.strictObject({ ...choice, ...expected, sourceToken });
export const deleteItemInput = z.strictObject({ expectedPlanRevision: z.coerce.number().pipe(revision) });
export const suggestionInput = z.union([
  z.strictObject({ ...expected, planItemId: uuid }),
  z.strictObject({ ...expected, ...slot }),
]);
export const optionsInput = z.strictObject({
  ...slot, q: z.string().trim().max(150).default(""),
  page: z.coerce.number().int().min(1).max(100000).default(1),
});
export const draftInput = z.strictObject({ ...expected, requestId: uuid });

export type PlanItemInput = z.infer<typeof planItem>;
export type CreatePlanInput = z.infer<typeof createPlanInput>;
export type AddItemInput = z.infer<typeof addItemInput>;
export type ChangeItemInput = z.infer<typeof changeItemInput>;
export type SuggestionInput = z.infer<typeof suggestionInput>;

export function localToday(timezone: string, now = new Date()): string {
  const pieces = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const part = (type: string) => pieces.find((piece) => piece.type === type)!.value;
  return `${part("year").padStart(4, "0")}-${part("month")}-${part("day")}`;
}

export function normalizedWeek(date: string): string[] {
  // UTC is used only for calendar arithmetic on date-only input.
  const monday = new Date(`${date}T00:00:00Z`);
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  return Array.from({ length: 7 }, (_, day) => {
    const next = new Date(monday);
    next.setUTCDate(next.getUTCDate() + day);
    const value = next.toISOString().split("T")[0];
    if (!localDate.safeParse(value).success) {
      throw new HttpError(422, "INVALID_WEEK", "Tuần nằm ngoài phạm vi ngày có thể lưu.");
    }
    return value;
  });
}
