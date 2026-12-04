import { z } from "zod";
import type { MenuAiConfig } from "../../../../config.ts";
import { mealType as mealTypeSchema } from "./planning-input.ts";
import type { MealType } from "./planning-readers.ts";
import type { PlannedDish, RankedDish, SlotCandidates } from "./planning-rules.ts";

/**
 * C2 AI-assisted suggestion. The rule engine filters hard constraints and computes every number; the local model
 * only chooses among those candidates, explains the choice and proposes dish ideas. Its output is never trusted:
 * unknown options are dropped, text containing digits is discarded, and any failure falls back to the rule choice.
 */
export interface JsonModel {
  readonly model: string;
  generateJson(system: string, user: string, schema: Record<string, unknown>): Promise<unknown>;
}

export class OllamaModel implements JsonModel {
  readonly model: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(config: Extract<MenuAiConfig, { provider: "ollama" }>) {
    this.model = config.model;
    this.baseUrl = config.baseUrl;
    this.timeoutMs = config.timeoutMs;
  }

  async generateJson(system: string, user: string, schema: Record<string, unknown>) {
    const response = await fetch(new URL("/api/chat", this.baseUrl), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: this.model, stream: false, format: schema, keep_alive: "30m",
        options: { temperature: 0.3, num_ctx: 8192 },
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!response.ok) throw new Error(`Ollama HTTP ${response.status}`);
    const body = await response.json() as { message?: { content?: unknown } };
    if (typeof body.message?.content !== "string") throw new Error("Ollama response has no message content.");
    return JSON.parse(body.message.content) as unknown;
  }
}

export function createMenuModel(config: MenuAiConfig): JsonModel | null {
  return config.provider === "ollama" ? new OllamaModel(config) : null;
}

export type AiStatus =
  | { status: "OFF" | "SKIPPED" }
  | { status: "USED" | "UNAVAILABLE"; model: string };
export interface Selection { selectedBy: "AI" | "RULE"; reason: string | null }
export interface DishIdea { name: string; mealType: MealType; reason: string }
export interface AiContext {
  preferences: readonly string[];
  avoidedTags: readonly string[];
  /** Titles already available to the user; ideas repeating them are dropped. */
  existingTitles: readonly string[];
}

const mealNames: Record<MealType, string> = { BREAKFAST: "Bữa sáng", LUNCH: "Bữa trưa", DINNER: "Bữa tối", SNACK: "Bữa phụ" };
const weekdays = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];
const maxIdeas = 3;

const system = [
  "Bạn là trợ lý lập thực đơn của ứng dụng NutriMate. Trả lời bằng tiếng Việt và chỉ trả JSON đúng schema.",
  "Chỉ được chọn phương án có trong danh sách. Số liệu dinh dưỡng đã được hệ thống tính; không tự tính lại.",
  "Lý do (reason) là một câu ngắn dưới hai mươi từ, nêu đặc điểm riêng của món được chọn (ví dụ nhiều đạm, nhẹ bụng, đổi vị),",
  "không lặp lại cùng một câu cho nhiều ô và KHÔNG chứa chữ số hay con số.",
  "Ưu tiên: đa dạng món trong tuần, không lặp một món quá nhiều, cân đối đạm/tinh bột/béo, hợp sở thích, gần ngân sách năng lượng.",
  "Ý tưởng món mới (ideas) phải là món chưa có trong danh sách, khác nhau rõ rệt (không chỉ đổi cách chế biến), phù hợp bữa ăn,",
  "tránh các nhãn thành phần cần tránh và không ghi số liệu.",
  "Đây là hỗ trợ lập kế hoạch, không phải tư vấn y khoa.",
].join("\n");

function round(value: string | null) {
  return value === null ? "?" : String(Math.round(Number(value)));
}

function describeOption(index: number, recipeKey: string, item: PlannedDish) {
  const { energyKcal, proteinG, carbG, fatG } = item.nutrients;
  return `${index + 1}) ${recipeKey} x${Number(item.portions)} phần: ${round(energyKcal)} kcal, đạm ${round(proteinG)} g, `
    + `tinh bột ${round(carbG)} g, béo ${round(fatG)} g`;
}

function recipeCatalog(candidates: readonly RankedDish[]) {
  const keys = new Map<string, string>();
  const lines: string[] = [];
  for (const { recipe } of candidates) {
    if (keys.has(recipe.id)) continue;
    const key = `R${keys.size + 1}`;
    keys.set(recipe.id, key);
    const tags = [...new Set(recipe.ingredients.flatMap(({ foodSnapshot }) => foodSnapshot.tags))].slice(0, 8);
    lines.push(`${key}: ${(recipe.title ?? "").slice(0, 80)}${tags.length ? ` [nhãn: ${tags.join(", ")}]` : ""}`);
  }
  return { keys, text: lines.join("\n") };
}

function contextText(context: AiContext) {
  return [
    `Sở thích: ${context.preferences.length ? context.preferences.join(", ") : "không khai báo"}.`,
    `Nhãn thành phần cần tránh: ${context.avoidedTags.length ? context.avoidedTags.join(", ") : "không có"}.`,
  ].join("\n");
}

function weekdayName(date: string) {
  return weekdays[new Date(`${date}T00:00:00Z`).getUTCDay()];
}

const ideaSchema = {
  type: "object",
  properties: {
    name: { type: "string" },
    mealType: { type: "string", enum: ["BREAKFAST", "LUNCH", "DINNER", "SNACK"] },
    reason: { type: "string" },
  },
  required: ["name", "mealType", "reason"],
};

const weekSchema = {
  type: "object",
  properties: {
    picks: {
      type: "array",
      items: {
        type: "object",
        properties: { slot: { type: "string" }, option: { type: "integer" }, reason: { type: "string" } },
        required: ["slot", "option", "reason"],
      },
    },
    ideas: { type: "array", items: ideaSchema },
  },
  required: ["picks", "ideas"],
};

const slotSchema = {
  type: "object",
  properties: {
    ranking: {
      type: "array",
      items: {
        type: "object", properties: { option: { type: "integer" }, reason: { type: "string" } }, required: ["option", "reason"],
      },
    },
    ideas: { type: "array", items: ideaSchema },
  },
  required: ["ranking", "ideas"],
};

const root = z.object({ ideas: z.array(z.unknown()).default([]) }).passthrough();
const weekPick = z.object({ slot: z.string(), option: z.number().int(), reason: z.string().optional() });
const slotRank = z.object({ option: z.number().int(), reason: z.string().optional() });
const ideaShape = z.object({ name: z.string(), mealType: mealTypeSchema, reason: z.string() });

/** Short single-line text without digits; numbers shown to users always come from the backend. */
export function cleanText(value: unknown, max = 160): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  if (!text || /\d/.test(text)) return null;
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function normalizedTitle(value: string) {
  return value.normalize("NFC").toLocaleLowerCase("vi-VN").replace(/\s+/g, " ").trim();
}

export function cleanIdeas(values: readonly unknown[], context: AiContext): DishIdea[] {
  const seen = new Set(context.existingTitles.map(normalizedTitle));
  const ideas: DishIdea[] = [];
  for (const value of values) {
    const parsed = ideaShape.safeParse(value);
    if (!parsed.success) continue;
    const name = cleanText(parsed.data.name, 80);
    const reason = cleanText(parsed.data.reason);
    if (!name || !reason || seen.has(normalizedTitle(name))) continue;
    seen.add(normalizedTitle(name));
    ideas.push({ name, mealType: parsed.data.mealType, reason });
    if (ideas.length === maxIdeas) break;
  }
  return ideas;
}

function unavailable(model: JsonModel, error: unknown): { ai: AiStatus } {
  console.warn(`Menu AI unavailable: ${error instanceof Error ? error.name : "UnknownError"}`);
  return { ai: { status: "UNAVAILABLE", model: model.model } };
}

export interface WeekChoice {
  items: (PlannedDish & Selection)[];
  ideas: DishIdea[];
  ai: AiStatus;
}

/** `ruleItems[i]` is the rule choice for `slots[i]` and fills any slot the model leaves out or answers invalidly. */
export async function chooseWeek(
  model: JsonModel | null, slots: readonly SlotCandidates[], ruleItems: readonly PlannedDish[], context: AiContext,
): Promise<WeekChoice> {
  const byRule = (): (PlannedDish & Selection)[] => ruleItems.map((item) => ({ ...item, selectedBy: "RULE", reason: null }));
  if (!model) return { items: byRule(), ideas: [], ai: { status: "OFF" } };
  if (!slots.length) return { items: [], ideas: [], ai: { status: "SKIPPED" } };
  // Slots with a single candidate have nothing to choose; leaving them out keeps the CPU-bound prompt short.
  const choosable = slots.flatMap((slot, index) => slot.candidates.length > 1 ? [index] : []);
  const catalog = recipeCatalog(slots.flatMap(({ candidates }) => candidates));
  const slotLines = choosable.map((index, key) => {
    const slot = slots[index];
    return [
      `S${key + 1} | ${weekdayName(slot.date)} ${slot.date} | ${mealNames[slot.mealType]} | ngân sách khoảng ${round(slot.budgetKcal)} kcal`,
      ...slot.candidates.map(({ recipe, item }, option) => `   ${describeOption(option, catalog.keys.get(recipe.id)!, item)}`),
    ].join("\n");
  });
  const user = [
    contextText(context),
    "Danh sách món:", catalog.text,
    ...choosable.length ? [
      "Các ô bữa cần chọn, mỗi ô chọn đúng một phương án theo số thứ tự:", ...slotLines,
      `Trả picks cho mọi ô (slot là mã S..., option là số thứ tự) và tối đa ${maxIdeas} ý tưởng món mới.`,
    ] : [`Không có ô nào cần chọn: trả picks rỗng và tối đa ${maxIdeas} ý tưởng món mới để làm thực đơn đa dạng hơn.`],
  ].join("\n");
  let raw: unknown;
  try {
    raw = await model.generateJson(system, user, weekSchema);
  } catch (error) {
    return { items: byRule(), ideas: [], ...unavailable(model, error) };
  }
  const parsed = root.extend({ picks: z.array(z.unknown()) }).safeParse(raw);
  if (!parsed.success) return { items: byRule(), ideas: [], ...unavailable(model, parsed.error) };
  const chosen = new Map<number, { option: number; reason: string | null }>();
  for (const value of parsed.data.picks) {
    const pick = weekPick.safeParse(value);
    if (!pick.success) continue;
    const key = /^S(\d+)$/.exec(pick.data.slot.trim()) ? Number(pick.data.slot.trim().slice(1)) - 1 : -1;
    const index = choosable[key] ?? -1;
    const slot = slots[index];
    if (!slot || chosen.has(index) || pick.data.option < 1 || pick.data.option > slot.candidates.length) continue;
    chosen.set(index, { option: pick.data.option - 1, reason: cleanText(pick.data.reason) });
  }
  if (choosable.length && !chosen.size) return { items: byRule(), ideas: [], ...unavailable(model, new Error("NoValidPick")) };
  const items = slots.map((slot, index): PlannedDish & Selection => {
    const pick = chosen.get(index);
    return pick
      ? { ...slot.candidates[pick.option].item, selectedBy: "AI", reason: pick.reason }
      : { ...ruleItems[index], selectedBy: "RULE", reason: null };
  });
  return { items, ideas: cleanIdeas(parsed.data.ideas, context), ai: { status: "USED", model: model.model } };
}

export interface SlotRanking {
  /** Permutation of candidate indexes: AI order first, remaining candidates keep rule order. */
  order: { index: number; selection: Selection }[];
  ideas: DishIdea[];
  ai: AiStatus;
}

export async function rankSlot(
  model: JsonModel | null, slot: { date: string; mealType: MealType; budgetKcal: string | null },
  candidates: readonly RankedDish[], context: AiContext,
): Promise<SlotRanking> {
  const byRule = (from = 0) => candidates.map((_, index) => index).slice(from)
    .map((index) => ({ index, selection: { selectedBy: "RULE", reason: null } as Selection }));
  if (!model) return { order: byRule(), ideas: [], ai: { status: "OFF" } };
  if (!candidates.length) return { order: [], ideas: [], ai: { status: "SKIPPED" } };
  const catalog = recipeCatalog(candidates);
  const user = [
    contextText(context),
    `Ô bữa: ${weekdayName(slot.date)} ${slot.date}, ${mealNames[slot.mealType]}, ngân sách còn lại khoảng ${round(slot.budgetKcal)} kcal.`,
    "Danh sách món:", catalog.text,
    "Phương án:", ...candidates.map(({ recipe, item }, index) => describeOption(index, catalog.keys.get(recipe.id)!, item)),
    `Xếp hạng các phương án từ phù hợp nhất (ranking: option là số thứ tự, kèm reason) và tối đa ${maxIdeas} ý tưởng món mới.`,
  ].join("\n");
  let raw: unknown;
  try {
    raw = await model.generateJson(system, user, slotSchema);
  } catch (error) {
    return { order: byRule(), ideas: [], ...unavailable(model, error) };
  }
  const parsed = root.extend({ ranking: z.array(z.unknown()) }).safeParse(raw);
  if (!parsed.success) return { order: byRule(), ideas: [], ...unavailable(model, parsed.error) };
  const order: SlotRanking["order"] = [];
  for (const value of parsed.data.ranking) {
    const rank = slotRank.safeParse(value);
    if (!rank.success) continue;
    const index = rank.data.option - 1;
    if (index < 0 || index >= candidates.length || order.some((entry) => entry.index === index)) continue;
    order.push({ index, selection: { selectedBy: "AI", reason: cleanText(rank.data.reason) } });
  }
  if (!order.length) return { order: byRule(), ideas: [], ...unavailable(model, new Error("NoValidRanking")) };
  for (const entry of byRule()) if (!order.some(({ index }) => index === entry.index)) order.push(entry);
  return { order, ideas: cleanIdeas(parsed.data.ideas, context), ai: { status: "USED", model: model.model } };
}
