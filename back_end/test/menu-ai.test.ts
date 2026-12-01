import assert from "node:assert/strict";
import { test } from "node:test";
import { readMenuAiConfig } from "../src/config.ts";
import type { PlanningRecipe } from "../src/modules/recipes/recipe-repository.ts";
import { chooseWeek, cleanIdeas, cleanText, rankSlot } from "../src/modules/weekly-plans/menu-ai.ts";
import type { JsonModel } from "../src/modules/weekly-plans/menu-ai.ts";
import { generateWeek, matchesSlotCandidates, number, rankRecipes, weekCandidateLimit } from "../src/modules/weekly-plans/planning-rules.ts";
import { fGen } from "./fixtures/planning.ts";

/** Test-only stand-in for the local model: returns a fixed answer or throws, and records prompts. */
function scriptedModel(answer: unknown | (() => never)) {
  const prompts: string[] = [];
  const model: JsonModel = {
    model: "test-model",
    async generateJson(system, user) {
      prompts.push(`${system}\n${user}`);
      if (typeof answer === "function") return (answer as () => never)();
      return answer;
    },
  };
  return { model, prompts };
}

async function variety() {
  const fixture = await fGen();
  const [base] = fixture.recipes;
  const recipe = (id: string, title: string, kcal: string): PlanningRecipe => ({
    ...base, id, recipeId: id, title, mealTypes: [],
    preview: { ...base.preview, perServing: { ...base.preview.perServing, energyKcal: kcal } },
  });
  const recipes = [recipe("v-a", "Cơm gà", "400"), recipe("v-b", "Bún bò", "420"), recipe("v-c", "Phở", "380")];
  return { ...fixture, recipes, week: generateWeek(fixture.days, recipes) };
}

const context = { preferences: [], avoidedTags: ["PEANUT"], existingTitles: ["Cơm gà", "Bún bò", "Phở"] };

test("AI week choice stays inside rule candidates, keeps rule fill-in and drops unsafe text", async () => {
  const { week, userId, days } = await variety();
  assert.equal(week.slots.length, 21);
  assert.ok(week.slots.every(({ candidates }) => candidates.length === 3 && candidates.length <= weekCandidateLimit));
  const { model, prompts } = scriptedModel({
    picks: [
      { slot: "S1", option: 2, reason: "Đổi vị so với hôm trước." },
      { slot: "S2", option: 3, reason: "Ăn 500 kcal là vừa." },
      { slot: "S2", option: 1, reason: "Trùng ô, phải bị bỏ." },
      { slot: "S3", option: 9, reason: "Phương án không tồn tại." },
      { slot: "S99", option: 1, reason: "Ô không tồn tại." },
    ],
    ideas: [
      { name: "Gỏi cuốn tôm", mealType: "LUNCH", reason: "Nhẹ và nhiều rau." },
      { name: "phở", mealType: "DINNER", reason: "Đã có trong danh sách." },
      { name: "Cháo 2 trứng", mealType: "BREAKFAST", reason: "Có chữ số." },
      { name: "Canh chua cá", mealType: "SLEEP", reason: "Loại bữa sai." },
      { name: "Bánh mì trứng", mealType: "BREAKFAST", reason: "Nhanh gọn." },
      { name: "Miến gà", mealType: "DINNER", reason: "Ấm bụng." },
      { name: "Xôi đậu", mealType: "BREAKFAST", reason: "Vượt giới hạn ba ý tưởng." },
    ],
  });
  const choice = await chooseWeek(model, week.slots, week.items, context);
  assert.deepEqual(choice.ai, { status: "USED", model: "test-model" });
  assert.equal(choice.items.length, 21);
  assert.equal(choice.items[0].recipeVersionId, week.slots[0].candidates[1].item.recipeVersionId);
  assert.deepEqual([choice.items[0].selectedBy, choice.items[0].reason], ["AI", "Đổi vị so với hôm trước."]);
  assert.equal(choice.items[1].recipeVersionId, week.slots[1].candidates[2].item.recipeVersionId);
  assert.equal(choice.items[1].reason, null, "reasons with numbers are discarded");
  assert.deepEqual(choice.items[2], { ...week.items[2], selectedBy: "RULE", reason: null });
  assert.ok(choice.items.slice(3).every(({ selectedBy }) => selectedBy === "RULE"));
  assert.ok(matchesSlotCandidates(choice.items, week.slots), "every AI pick is a confirmable candidate");
  assert.deepEqual(choice.ideas.map(({ name }) => name), ["Gỏi cuốn tôm", "Bánh mì trứng", "Miến gà"]);
  assert.ok(choice.ideas.every((idea) => !("energyKcal" in idea)));
  const prompt = prompts.join("\n");
  assert.ok(!prompt.includes(userId) && !prompt.includes(days[0].goal!.goalVersionId), "no identifiers reach the model");
  assert.match(prompt, /PEANUT/);
});

test("AI failures, timeouts and malformed answers fall back to the rule choice", async () => {
  const { week } = await variety();
  const off = await chooseWeek(null, week.slots, week.items, context);
  assert.deepEqual(off.ai, { status: "OFF" });
  assert.ok(off.items.every((item, index) => item.recipeVersionId === week.items[index].recipeVersionId && item.selectedBy === "RULE"));
  const timeout = scriptedModel(() => { throw new DOMException("timed out", "TimeoutError"); });
  for (const model of [timeout.model, scriptedModel("not json").model, scriptedModel({ picks: [{ slot: "S1", option: 0 }], ideas: [] }).model]) {
    const result = await chooseWeek(model, week.slots, week.items, context);
    assert.deepEqual(result.ai, { status: "UNAVAILABLE", model: "test-model" });
    assert.deepEqual(result.ideas, []);
    assert.ok(result.items.every(({ selectedBy }) => selectedBy === "RULE"));
  }
  assert.deepEqual((await chooseWeek(timeout.model, [], [], context)).ai, { status: "SKIPPED" });
  assert.equal(timeout.prompts.length, 1, "no model call when there is nothing to choose");
});

test("confirmation accepts only one candidate per slot from the recomputed set", async () => {
  const { week } = await variety();
  const items = week.items.map(({ date, mealType, recipeVersionId, portions }) => ({ date, mealType, recipeVersionId, portions }));
  assert.ok(matchesSlotCandidates(items, week.slots));
  const other = week.slots[0].candidates[2].item;
  assert.ok(matchesSlotCandidates([{ ...items[0], recipeVersionId: other.recipeVersionId, portions: other.portions }, ...items.slice(1)], week.slots));
  assert.ok(!matchesSlotCandidates([{ ...items[0], portions: number(items[0].portions).plus(0.5).toFixed(6) }, ...items.slice(1)], week.slots));
  assert.ok(!matchesSlotCandidates([{ ...items[0], recipeVersionId: "not-a-candidate" }, ...items.slice(1)], week.slots));
  assert.ok(!matchesSlotCandidates([items[0], items[0], ...items.slice(2)], week.slots), "one item per slot");
  assert.ok(!matchesSlotCandidates(items.slice(1), week.slots), "all suggested slots are confirmed together");
});

test("AI slot ranking reorders candidates and appends the ones it skipped in rule order", async () => {
  const { recipes, days: [day] } = await variety();
  const ranked = rankRecipes(recipes, day, "LUNCH", number(600), number(1800), new Map());
  assert.equal(ranked.length, 5);
  const { model } = scriptedModel({
    ranking: [{ option: 3, reason: "Đa dạng hơn." }, { option: 3, reason: "Trùng." }, { option: 7, reason: "Ngoài phạm vi." }],
    ideas: [{ name: "Cá kho tộ", mealType: "LUNCH", reason: "Giàu đạm." }],
  });
  const slot = { date: day.date, mealType: "LUNCH" as const, budgetKcal: "600" };
  const result = await rankSlot(model, slot, ranked, context);
  assert.deepEqual(result.order.map(({ index }) => index), [2, 0, 1, 3, 4]);
  assert.deepEqual(result.order[0].selection, { selectedBy: "AI", reason: "Đa dạng hơn." });
  assert.ok(result.order.slice(1).every(({ selection }) => selection.selectedBy === "RULE"));
  assert.deepEqual(result.ideas, [{ name: "Cá kho tộ", mealType: "LUNCH", reason: "Giàu đạm." }]);
  const failed = await rankSlot(scriptedModel(() => { throw new Error("offline"); }).model, slot, ranked, context);
  assert.deepEqual(failed.order.map(({ index }) => index), [0, 1, 2, 3, 4]);
  assert.equal(failed.ai.status, "UNAVAILABLE");
});

test("AI text cleaning and configuration defaults", () => {
  assert.equal(cleanText("  Nhiều   rau\nxanh. "), "Nhiều rau xanh.");
  assert.equal(cleanText("Khoảng 300 kcal"), null);
  assert.equal(cleanText(42), null);
  assert.equal(cleanText("a".repeat(200), 10)?.length, 10);
  assert.deepEqual(cleanIdeas([{ name: "Cơm Gà", mealType: "LUNCH", reason: "Trùng tên." }], context), []);
  assert.deepEqual(readMenuAiConfig({}), { provider: "off" });
  assert.deepEqual(readMenuAiConfig({ MENU_AI_PROVIDER: "ollama" }), {
    provider: "ollama", baseUrl: "http://127.0.0.1:11434", model: "qwen2.5:3b", timeoutMs: 180000,
  });
  assert.throws(() => readMenuAiConfig({ MENU_AI_PROVIDER: "cloud" }), /ollama or off/);
  assert.throws(() => readMenuAiConfig({ MENU_AI_PROVIDER: "ollama", OLLAMA_BASE_URL: "http://user:secret@host" }), /without credentials/);
  assert.throws(() => readMenuAiConfig({ MENU_AI_PROVIDER: "ollama", MENU_AI_TIMEOUT_MS: "0" }), /MENU_AI_TIMEOUT_MS/);
});

test("single-candidate slots are not sent to the model; it only proposes dish ideas", async () => {
  const { days, recipes } = await fGen();
  const week = generateWeek(days, recipes);
  assert.ok(week.slots.every(({ candidates }) => candidates.length === 1));
  const { model, prompts } = scriptedModel({ picks: [], ideas: [{ name: "Gỏi cuốn tôm", mealType: "LUNCH", reason: "Thêm rau." }] });
  const choice = await chooseWeek(model, week.slots, week.items, context);
  assert.deepEqual(choice.ai, { status: "USED", model: "test-model" });
  assert.ok(choice.items.every(({ selectedBy }, index) => selectedBy === "RULE" && choice.items[index].recipeVersionId === week.items[index].recipeVersionId));
  assert.equal(choice.ideas.length, 1);
  assert.doesNotMatch(prompts[0], /^S\d+ \|/m);
});
