import type { Nutrients } from "../recipes/api";

export type MealType = "BREAKFAST" | "LUNCH" | "DINNER" | "SNACK";
export interface Slot { date: string; mealType: MealType }
export interface Choice { recipeVersionId: string; portions: string }
export type ItemInput = Slot & Choice;
export interface Dish extends ItemInput {
  recipeId: string;
  title: string;
  nutrients: Nutrients;
}
export interface SavedDish extends Dish { id: string; fromRevision: number; logged: boolean }
export interface Day {
  date: string;
  targetKcal: string | null;
  actualKcal: string | null;
  projectedKcal: string | null;
  differenceKcal: string | null;
  planned: Nutrients;
}
export interface Week {
  weekStart: string;
  plan: { id: string; revision: number; weekStart: string } | null;
  revision: number | null;
  historical: boolean;
  items: SavedDish[];
  days: Day[];
}
export interface Warning { date: string; mealType?: MealType; code: string; message: string }
/** AI only picks among backend candidates; every number shown still comes from the backend. */
export interface AiSelection { selectedBy: "AI" | "RULE"; reason: string | null }
export interface DishIdea { name: string; mealType: MealType; reason: string }
export type AiStatus = { status: "OFF" | "SKIPPED" } | { status: "USED" | "UNAVAILABLE"; model: string };
export interface Preview {
  items: (Dish & Partial<AiSelection>)[];
  days: Day[];
  sourceToken?: string;
  warnings: Warning[];
  ideas?: DishIdea[];
  ai?: AiStatus;
}
export interface SuggestedDish extends Dish, Partial<AiSelection> {
  projectedKcal: string | null;
  differenceKcal: string | null;
  changeKcal: string | null;
  ingredients: { foodId: string; name: string; unit: string; delta: string }[];
}
export interface Suggestions {
  candidates: SuggestedDish[];
  sourceToken: string;
  warnings: Warning[];
  remainingKcal: string | null;
  day: Day;
  ideas?: DishIdea[];
  ai?: AiStatus;
}
export interface Options {
  items: { recipeVersionId: string; recipeId: string; title: string; perServing: Nutrients }[];
  page: number;
  pageSize: number;
  total: number;
}

export const meals: { id: MealType; name: string }[] = [
  { id: "BREAKFAST", name: "Bữa sáng" }, { id: "LUNCH", name: "Bữa trưa" },
  { id: "DINNER", name: "Bữa tối" }, { id: "SNACK", name: "Bữa phụ" },
];
export const mealName = (id: MealType) => meals.find((meal) => meal.id === id)!.name;
const localFormat = new Intl.DateTimeFormat("vi-VN", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" });
const dayFormat = new Intl.DateTimeFormat("vi-VN", { timeZone: "UTC", weekday: "long" });
export const formatDate = (date: string) => localFormat.format(new Date(`${date}T00:00:00Z`));
export const formatDay = (date: string) => dayFormat.format(new Date(`${date}T00:00:00Z`));
export function shiftDate(date: string, amount: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().split("T")[0];
}
export const asInput = ({ date, mealType, recipeVersionId, portions }: ItemInput): ItemInput => ({ date, mealType, recipeVersionId, portions });
