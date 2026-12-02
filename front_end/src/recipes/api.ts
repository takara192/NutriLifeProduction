export interface Issue {
  field: string;
  code: string;
  message: string;
}

export interface Nutrients {
  energyKcal: string | null;
  proteinG: string | null;
  carbG: string | null;
  fatG: string | null;
}

export interface Preview {
  totals: Nutrients;
  perServing: Nutrients;
  issues: Issue[];
  sourceToken: string;
  canPublish: boolean;
}

export interface Ingredient {
  id: string;
  foodId: string;
  displayName: string;
  amount: string;
  unit: string;
  normalizedQty: string | null;
  normalizedUnit: string | null;
  foodSnapshot: { foodName: string; baseUnit: string | null };
}

export interface RecipeVersion {
  id: string;
  version: number;
  state: "DRAFT" | "ACTIVE";
  title: string | null;
  servings: string | null;
  instructions: string | null;
  mealTypes: string[];
  ingredients: Ingredient[];
  preview: Preview;
}

export interface RecipeSummary {
  id: string;
  state: "DRAFT" | "ACTIVE" | "ARCHIVED";
  title: string | null;
  servings: string | null;
  energyKcalPerServing: string | null;
  revision: number;
  hasDraft: boolean;
  isSystem: boolean;
  canEdit: boolean;
  updatedAt: string;
}

export interface RecipeDetail extends Omit<RecipeSummary, "title" | "servings" | "energyKcalPerServing"> {
  published: RecipeVersion | null;
  draft: RecipeVersion | null;
}

export interface FoodOption {
  id: string;
  name: string;
  baseUnit: string | null;
  units: string[];
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly errors: Issue[];
  readonly currentRevision?: number;

  constructor(status: number, body?: { code?: string; message?: string; errors?: Issue[]; currentRevision?: number }) {
    super(body?.message || "Không thể tải dữ liệu. Vui lòng thử lại.");
    this.status = status;
    this.code = body?.code ?? "UNKNOWN_ERROR";
    this.errors = body?.errors ?? [];
    this.currentRevision = body?.currentRevision;
  }
}

// The host application's A module supplies its current CSRF headers after login/restore.
// Resolve on every write so token rotation does not leave stale headers in C.
let writeProtection: (() => Promise<Record<string, string>> | Record<string, string>) | undefined;
export function configureApiWriteProtection(provider: typeof writeProtection): void {
  writeProtection = provider;
}

export async function api<T>(path: string, options?: { method?: string; data?: unknown; signal?: AbortSignal }): Promise<T> {
  let response: Response;
  try {
    const method = (options?.method ?? "GET").toUpperCase();
    const protection = !["GET", "HEAD", "OPTIONS"].includes(method) ? await writeProtection?.() : undefined;
    response = await fetch(`/api/v1${path}`, {
      method,
      credentials: "same-origin",
      headers: { ...protection, ...(options?.data === undefined ? {} : { "Content-Type": "application/json" }) },
      body: options?.data === undefined ? undefined : JSON.stringify(options.data),
      signal: options?.signal,
    });
  } catch (error) {
    if (options?.signal?.aborted) throw error;
    throw new ApiError(0);
  }
  if (response.status === 204) return undefined as T;
  if (response.status === 401) window.dispatchEvent(new Event("nutrimate:session-expired"));
  const body = await response.json().catch(() => undefined);
  if (!response.ok || body === undefined) throw new ApiError(response.status, body);
  return body as T;
}

export const stateLabels = { DRAFT: "Bản nháp", ACTIVE: "Đã công bố", ARCHIVED: "Đã lưu trữ" };
export const mealTypes = [
  { id: "BREAKFAST", label: "Bữa sáng" }, { id: "LUNCH", label: "Bữa trưa" },
  { id: "DINNER", label: "Bữa tối" }, { id: "SNACK", label: "Bữa phụ" },
];

const numberFormatter = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });
export function displayNumber(value: string | null): string {
  return value === null ? "—" : numberFormatter.format(Number(value));
}
