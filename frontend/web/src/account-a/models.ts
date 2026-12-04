export const weekdays = { mon: "Thứ Hai", tue: "Thứ Ba", wed: "Thứ Tư", thu: "Thứ Năm", fri: "Thứ Sáu", sat: "Thứ Bảy", sun: "Chủ nhật" };
export const reminderNames: Record<string, string> = { meal_log: "Ghi bữa ăn", workout: "Tập luyện", meal_plan: "Lập thực đơn" };
export const dayNames = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];
export type Schedule = { sessions_per_week: number; free_days: string[]; reminder_times: string[] };
export type Goal = { id?: string; effective_date: string; calories_target: number; protein_g: number | null; carbs_g: number | null; fat_g: number | null };
export type Interpreter = { name: string; provider: string; is_llm: boolean; description: string };
export type Draft = { id: string; revision: number; status: string; source_text: string; expires_at: number; schedule?: Partial<Schedule>; goal?: Goal; question?: string; missing_fields?: string[]; ai_status?: string; interpreter?: Interpreter; suggested_effective_date?: string; result?: { goal: Goal } };
export type Reminder = { id: string; type: string; is_active: boolean; cron_pattern: string; active_from: string | null; active_until: string | null; device_tokens: string[] };
export type Occurrence = { rule_id: string | null; date: string; time: string; kind: string; source: string; moved_from?: { date: string; time: string } };
export type ExceptionData = { action: "skip" | "move"; occurrence_date: string; original_time: string; new_date: string | null; new_time: string | null };
export type Exception = ExceptionData & { id: string; reminder_rule_id: string | null };
export const clockPattern = /^([01]\d|2[0-3]):[0-5]\d$/;
export function scheduleValues(count: string, days: string[], clocks: string): Schedule {
  const sessions_per_week = Number(count);
  const reminder_times = [...new Set(clocks.split(/[,\n]/).map(x => x.trim()).filter(Boolean))].sort();
  if (!Number.isInteger(sessions_per_week) || sessions_per_week < 1 || sessions_per_week > 7) throw new Error("Số buổi phải từ 1 đến 7.");
  if (days.some(d => !Object.hasOwn(weekdays, d))) throw new Error("Ngày tập chưa hợp lệ.");
  const free_days = [...new Set(days)];
  if (reminder_times.length > 10 || reminder_times.some(t => !clockPattern.test(t))) throw new Error("Giờ nhắc dùng HH:MM, tối đa 10 giờ, cách nhau bằng dấu phẩy.");
  if (reminder_times.length && free_days.length * reminder_times.length !== sessions_per_week) throw new Error("Số ngày × số giờ nhắc phải khớp số buổi mỗi tuần.");
  return { sessions_per_week, free_days, reminder_times };
}
export function weeklyCron(clock: string, days: number[]) {
  if (!clockPattern.test(clock) || !days.length || days.some(d => !Number.isInteger(d) || d < 0 || d > 6)) throw new Error("Chọn giờ hợp lệ và ít nhất một ngày nhắc.");
  const [hour, minute] = clock.split(":").map(Number);
  const selected = [...new Set(days)].sort();
  return `${minute} ${hour} * * ${selected.length === 7 ? "*" : selected.join(",")}`;
}
export function readWeekly(cron: string): { clock: string; days: number[] } | null {
  const [minute, hour, dom, month, day, ...extra] = cron.trim().split(/\s+/);
  if (extra.length || dom !== "*" || month !== "*" || !/^\d+$/.test(minute ?? "") || !/^\d+$/.test(hour ?? "")) return null;
  const clock = `${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`;
  if (!clockPattern.test(clock)) return null;
  if (day === "*") return { clock, days: [0, 1, 2, 3, 4, 5, 6] };
  const labels = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
  const days = day?.split(",").map(d => /^\d$/.test(d) ? Number(d) % 7 : labels.indexOf(d.toUpperCase())) ?? [];
  if (!days.length || days.some(d => d < 0 || d > 6) || day.split(",").some(d => /^\d$/.test(d) && Number(d) > 7)) return null;
  return { clock, days: [...new Set(days)] };
}
export function exceptionFor(item: Occurrence, action: "skip" | "move", date?: string, clock?: string): ExceptionData {
  return { action, occurrence_date: item.moved_from?.date ?? item.date, original_time: item.moved_from?.time ?? item.time,
    new_date: action === "move" ? date ?? item.date : null, new_time: action === "move" ? clock ?? item.time : null };
}

export function sessionWhen(value: string | number | undefined): string {
  if (value == null) return "Chưa ghi nhận";
  const normalized = typeof value === "number" ? (value < 1e12 ? value * 1000 : value)
    : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(value) ? value + "Z" : value;
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? "Chưa ghi nhận" : new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" }).format(date);
}
