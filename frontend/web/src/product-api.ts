const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);

export class ProductError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export async function productRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (!safeMethods.has(options.method ?? "GET")) headers.set("X-NutriMate-Client", "web");
  if (typeof options.body === "string") headers.set("Content-Type", "application/json");
  const response = await fetch(path, { ...options, headers, credentials: "same-origin" });
  if (response.status === 401 && !path.startsWith("/api/auth/")) window.dispatchEvent(new Event("nutrimate:session-expired"));
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null);
  if (!response.ok || body === null) {
    const fields = Array.isArray(body?.field_errors) ? body.field_errors.map((issue: { message?: string }) => issue.message).filter(Boolean).join(" ") : body?.field_errors && typeof body.field_errors === "object" ? Object.values(body.field_errors).filter(value => typeof value === "string").join(" ") : "";
    const detail = Array.isArray(body?.detail) ? body.detail.map((issue: { msg?: string }) => issue.msg ?? "").filter(Boolean).join("; ") : "";
    const message = typeof body?.detail === "string" ? body.detail : fields || body?.message || body?.error?.message || detail;
    throw new ProductError(response.status, message || "Không thể tải dữ liệu. Vui lòng thử lại.");
  }
  return body as T;
}

export interface Account {
  id: string;
  email: string;
  role?: "member" | "admin";
  timezone?: string;
}

export function dateInVietnam(value = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).format(value);
}

export function shiftDate(date: string, days: number) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function weekOf(date: string) {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return shiftDate(date, -((day + 6) % 7));
}

export function formatNumber(value: number, precision = 0) {
  return new Intl.NumberFormat("vi-VN", { maximumFractionDigits: precision }).format(value);
}
