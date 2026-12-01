import type { Knex } from "knex";
import { validate, previewInput } from "../src/modules/recipes/recipe-input.ts";
import { calculateRecipeNutrition } from "../src/modules/recipes/recipe-nutrition.ts";
import { RecipeRepository } from "../src/modules/recipes/recipe-repository.ts";
import { createDemoFoodCatalog, demoFoodIds, demoUsers } from "./recipe-catalog.ts";

export const sampleRecipeId = "d697d90e-c1bb-4d09-b92d-a0af1a2c8021";

const samples = [
  {
    id: sampleRecipeId, title: "Cơm trứng và cải xanh", servings: "2", mealTypes: ["LUNCH", "DINNER"],
    instructions: "Luộc cải xanh. Ốp trứng và dùng cùng cơm nóng.",
    ingredients: [
      { foodId: demoFoodIds.rice, amount: "300", unit: "g" },
      { foodId: demoFoodIds.eggs, amount: "2", unit: "quả" },
      { foodId: demoFoodIds.greens, amount: "150", unit: "g" },
    ],
  },
  {
    id: "d697d90e-c1bb-4d09-b92d-a0af1a2c8022", title: "Ức gà áp chảo", servings: "2", mealTypes: ["DINNER"],
    instructions: "Áp chảo ức gà rồi dọn cùng cải xanh.",
    ingredients: [
      { foodId: demoFoodIds.chicken, amount: "300", unit: "g" },
      { foodId: demoFoodIds.oil, amount: "1", unit: "thìa" },
      { foodId: demoFoodIds.greens, amount: "200", unit: "g" },
    ],
  },
];

const breakfast = {
  id: "d697d90e-c1bb-4d09-b92d-a0af1a2c8023", title: "Cơm sáng và trứng luộc", servings: "1", mealTypes: ["BREAKFAST"],
  instructions: "Luộc trứng, thái đôi và dùng cùng cơm nóng.",
  ingredients: [
    { foodId: demoFoodIds.rice, amount: "190", unit: "g" },
    { foodId: demoFoodIds.eggs, amount: "1", unit: "quả" },
  ],
};

export async function seedDemoRecipes(database: Knex, includeBreakfast = false): Promise<void> {
  const repository = new RecipeRepository(database);
  const catalog = createDemoFoodCatalog();
  for (const { id, ...fields } of includeBreakfast ? [...samples, breakfast] : samples) {
    const input = validate(previewInput, fields);
    const preview = await calculateRecipeNutrition(catalog, demoUsers.demo1, input);
    if (!preview.canPublish) throw new Error(`Invalid C1 demo recipe ${id}.`);
    await repository.ensureSystemRecipe(id, { state: "ACTIVE", input, preview });
  }
}
