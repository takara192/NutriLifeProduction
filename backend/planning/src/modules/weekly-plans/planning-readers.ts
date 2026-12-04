import type { Knex } from "knex";

export type MealType = "BREAKFAST" | "LUNCH" | "DINNER" | "SNACK";

export interface ActiveGoal<GoalVersionId, FoodId> {
  readonly goalVersionId: GoalVersionId;
  readonly effectiveFrom: string;
  readonly energyKcal: string | null;
  readonly preferences: readonly string[];
  readonly avoidedFoodIds: readonly FoodId[];
  readonly avoidedTags: readonly string[];
  readonly profileRevision: number;
}

export interface GoalReader<UserId, GoalVersionId, FoodId> {
  /** Returns the IANA timezone from the user profile when available. */
  timezoneFor?(userId: UserId): Promise<string | null>;
  /** Reads the goal effective on the user's local calendar date (YYYY-MM-DD), using trx when supplied. */
  activeAt(userId: UserId, localDate: string, trx?: Knex.Transaction): Promise<ActiveGoal<GoalVersionId, FoodId> | null>;
}

export interface ConfirmedMealLine<MealId, MealItemId, PlanItemId> {
  readonly mealId: MealId;
  readonly mealItemId: MealItemId;
  readonly localDate: string;
  readonly mealType: MealType;
  readonly energyKcal: string | null;
  readonly source: {
    readonly planItemId: PlanItemId;
    readonly planRevision: number;
  } | null;
  readonly revision: number;
}

export interface MealReader<UserId, MealId, MealItemId, PlanItemId> {
  /** Reads confirmed lines for the user and local date, one row per meal item. Uses trx when supplied. */
  readConfirmed(
    userId: UserId,
    localDate: string,
    trx?: Knex.Transaction,
  ): Promise<readonly ConfirmedMealLine<MealId, MealItemId, PlanItemId>[]>;
}
