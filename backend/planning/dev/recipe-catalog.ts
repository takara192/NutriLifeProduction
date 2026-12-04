import type { FoodCatalogReader, FoodNutrients, FoodSnapshot } from "../src/modules/recipes/food-reader.ts";

export const demoUsers = {
  demo1: "e181b3c1-6538-4208-8d3e-943a49bb0b42",
  demo2: "e181b3c1-6538-4208-8d3e-943a49bb0b43",
};

export const demoFoodIds = {
  rice: "3875060b-876d-430a-a2b9-425630238f01",
  eggs: "3875060b-876d-430a-a2b9-425630238f02",
  greens: "3875060b-876d-430a-a2b9-425630238f03",
  chicken: "3875060b-876d-430a-a2b9-425630238f04",
  oil: "3875060b-876d-430a-a2b9-425630238f05",
  privateFood: "3875060b-876d-430a-a2b9-425630238f06",
};

function food(id: string, name: string, nutrients: FoodNutrients, options: Partial<FoodSnapshot<string>> = {}): FoodSnapshot<string> {
  return {
    id, name, visibility: "PUBLIC", active: true, baseAmount: "100", baseUnit: "g",
    nutrients, servings: [{ unit: "kg", factorToBase: "1000" }], tags: [], tagDataComplete: true, dataRevision: 1,
    ...options,
  };
}

// Quantities and nutrition values in this catalog are synthetic fixtures.
const foods = [
  food(demoFoodIds.rice, "Cơm trắng", { energyKcal: "120", proteinG: "2.5", carbG: "26", fatG: "0.3" }, {
    servings: [{ unit: "kg", factorToBase: "1000" }, { unit: "bát", factorToBase: "150" }],
  }),
  food(demoFoodIds.eggs, "Trứng gà", { energyKcal: "72", proteinG: "6", carbG: "0.4", fatG: "5" }, {
    baseAmount: "1", baseUnit: "quả", servings: [], tags: ["EGG"],
  }),
  food(demoFoodIds.greens, "Cải xanh", { energyKcal: "22", proteinG: "1.8", carbG: "3.5", fatG: "0.3" }),
  food(demoFoodIds.chicken, "Ức gà", { energyKcal: "151", proteinG: "29", carbG: "0", fatG: "3.5" }),
  food(demoFoodIds.oil, "Dầu ô liu", { energyKcal: "820", proteinG: "0", carbG: "0", fatG: "91" }, {
    baseUnit: "ml", servings: [{ unit: "thìa", factorToBase: "15" }],
  }),
  food(demoFoodIds.privateFood, "Thực phẩm riêng chưa đủ dinh dưỡng", {
    energyKcal: "95", proteinG: "6", carbG: null, fatG: "3",
  }, { visibility: "PRIVATE", tagDataComplete: false }),
];

function visible(userId: string, item: FoodSnapshot<string>): boolean {
  return item.visibility === "PUBLIC" || userId === demoUsers.demo1;
}

export function createDemoFoodCatalog(): FoodCatalogReader {
  return {
    async get(userId, id) {
      return foods.find((item) => item.id === id && visible(userId, item)) ?? null;
    },
    async search(userId, query, limit) {
      const lower = query.toLocaleLowerCase("vi");
      return foods.filter((item) => item.active && visible(userId, item) && item.name.toLocaleLowerCase("vi").includes(lower))
        .slice(0, limit);
    },
  };
}
