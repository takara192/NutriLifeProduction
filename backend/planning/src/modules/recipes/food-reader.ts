import type { Knex } from "knex";

export interface FoodNutrients {
  readonly energyKcal: string | null;
  readonly proteinG: string | null;
  readonly carbG: string | null;
  readonly fatG: string | null;
}

export interface FoodSnapshot<FoodId> {
  readonly id: FoodId;
  readonly name: string;
  readonly visibility: "PUBLIC" | "PRIVATE";
  readonly active: boolean;
  readonly baseAmount: string | null;
  readonly baseUnit: string | null;
  readonly nutrients: FoodNutrients;
  readonly servings: ReadonlyArray<{
    readonly unit: string;
    readonly factorToBase: string;
  }>;
  readonly tags: readonly string[];
  readonly tagDataComplete: boolean;
  readonly dataRevision: number;
}

export interface FoodReader<UserId, FoodId> {
  /** Returns null if the food is missing or inaccessible to the user. */
  /** When trx is supplied, read and lock source/permission rows through it until commit. */
  get(userId: UserId, foodId: FoodId, trx?: Knex.Transaction): Promise<FoodSnapshot<FoodId> | null>;
}

export interface FoodCatalogReader extends FoodReader<string, string> {
  /** Lists active, visible foods in a deterministic order, up to limit. */
  search(userId: string, query: string, limit: number): Promise<readonly FoodSnapshot<string>[]>;
}
