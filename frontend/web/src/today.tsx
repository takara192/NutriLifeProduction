import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { dateInVietnam, formatNumber, productRequest, weekOf } from "./product-api";
import type { Account } from "./product-api";

export function Icon({ name }: { name: string }) {
  return <i className={`bi bi-${name}`} aria-hidden="true" />;
}

type Diary = { summary: { calories: number; protein: number; carbs: number; fat: number; waterMl: number }; waterEntries: unknown[] };
type WorkoutToday = { today: { kind: string; title: string | null; items: number | null; minutes: number | null; planId: string | null; sessionId: string | null };
  week: { days: number; target: number | null; streak: number }; plan: { done: number; total: number } | null;
  latest: { id: string; title: string; date: string } | null };
type Plans = { items: { id: string; date: string; title: string; mealType: string; logged: boolean }[] };
type Goal = { calories_target: number };
type TodayData = { diary?: Diary; workout?: WorkoutToday; plans?: Plans; goal?: Goal };
const meals = { BREAKFAST: "Bữa sáng", LUNCH: "Bữa trưa", DINNER: "Bữa tối", SNACK: "Bữa phụ" } as Record<string, string>;

export function Today({ account }: { account: Account | null }) {
  const date = dateInVietnam();
  const [data, setData] = useState<TodayData>({});
  const [loading, setLoading] = useState(Boolean(account));
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    if (!account) return;
    const controller = new AbortController();
    const req = <T,>(path: string) => productRequest<T>(path, { signal: controller.signal });
    void Promise.allSettled([
      req<{ data: Diary }>(`/api/diary?date=${date}`),
      req<{ data: WorkoutToday }>("/api/workout/execution/today"),
      req<Plans>(`/api/v1/weekly-plans?week=${weekOf(date)}`),
      req<Goal>(`/api/goals/active?date=${date}`).catch((error) => {
        if (error.status === 404) return undefined;
        throw error;
      }),
    ]).then(([diary, workout, plans, goal]) => {
      if (controller.signal.aborted) return;
      setData({ diary: diary.status === "fulfilled" ? diary.value.data : undefined,
        workout: workout.status === "fulfilled" ? workout.value.data : undefined,
        plans: plans.status === "fulfilled" ? plans.value : undefined,
        goal: goal.status === "fulfilled" ? goal.value : undefined });
      setUnavailable([diary, workout, plans, goal].some((result) => result.status === "rejected"));
      setLoading(false);
    });
    return () => controller.abort();
  }, [account, date]);

  const displayDate = new Intl.DateTimeFormat("vi-VN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
  const diary = data.diary?.summary;
  const week = data.workout?.week;
  const workout = data.workout?.today;
  const workoutStatus: Record<string, string> = { SCHEDULED: "Chưa tập", REST: "Hôm nay nghỉ", TRAINED: "Đã tập hôm nay",
    COMPLETED: "Đã hoàn thành kế hoạch", IN_PROGRESS: "Đang tập dở", NONE: "Chưa có kế hoạch tập" };
  const planItems = data.plans?.items.filter((item) => item.date === date) ?? [];
  const value = (amount: number | undefined, precision = 0) => amount === undefined ? "—" : formatNumber(amount, precision);

  return <div className="nm-dashboard" aria-busy={loading}>
    <div className="nm-title"><div><h1>Hôm nay</h1><p>Theo dõi bữa ăn và buổi tập của bạn.</p></div><span className="nm-date"><Icon name="calendar3" /> {displayDate}</span></div>
    <section className="nm-hero" aria-label="Ghi nhật ký hôm nay">
      <div className="nm-hero-content">
        <h2>Ghi bữa ăn<br />và buổi tập</h2>
        <p>Xem lại bữa ăn và buổi tập đã lưu trong báo cáo tuần.</p>
        <div className="nm-hero-actions">
          <Link className="nm-button nm-button-light" to={account ? "/nutrition?add=meal" : "/account?next=nutrition"}><Icon name="plus-lg" /> Thêm bữa ăn</Link>
          <Link className="nm-button nm-button-outline" to={account ? "/workout" : "/account?next=workout"}><Icon name="activity" /> Buổi tập hôm nay</Link>
        </div>
      </div>
      <div className="nm-hero-picture" aria-hidden="true" />
    </section>
    {unavailable && <p className="nm-feedback" role="status">Một số dữ liệu đang không tải được. Những mục chưa đọc được sẽ hiển thị dấu gạch ngang.</p>}
    <div className="nm-section-title"><h2>Tổng quan</h2><Link to="/progress">Xem tiến độ <Icon name="arrow-right" /></Link></div>
    <div className="nm-metrics">
      <article className="nm-card nm-metric">
        <div className="nm-metric-top"><span className="nm-icon nm-peach"><Icon name="fire" /></span><Link to="/nutrition" aria-label="Mở nhật ký ăn uống"><Icon name="arrow-up-right" /></Link></div>
        <h3>Năng lượng đã ghi</h3><p><strong>{value(diary?.calories)}</strong> <span>kcal</span></p>
        <div className="nm-macros"><span>Đạm <b>{value(diary?.protein, 1)} g</b></span><span>Carb <b>{value(diary?.carbs, 1)} g</b></span><span>Béo <b>{value(diary?.fat, 1)} g</b></span></div>
        {data.goal && <p className="nm-metric-note">Mục tiêu hôm nay {formatNumber(data.goal.calories_target)} kcal</p>}
      </article>
      <article className="nm-card nm-metric">
        <div className="nm-metric-top"><span className="nm-icon nm-blue"><Icon name="droplet" /></span><Link to="/nutrition" aria-label="Mở nhật ký nước"><Icon name="arrow-up-right" /></Link></div>
        <h3>Nước đã ghi</h3><p><strong>{value(diary?.waterMl)}</strong> <span>ml</span></p>
        <p className="nm-metric-note">{data.diary?.waterEntries?.length ? `${data.diary.waterEntries.length} lần ghi hôm nay` : diary ? "Chưa có lần ghi nước hôm nay" : "Từ nhật ký uống nước"}</p>
      </article>
      <article className="nm-card nm-metric">
        <div className="nm-metric-top"><span className="nm-icon nm-mint"><Icon name="activity" /></span><Link to="/workout" aria-label="Mở nhật ký vận động"><Icon name="arrow-up-right" /></Link></div>
        <h3>Ngày tập tuần này</h3><p><strong>{week ? value(week.days) + (week.target ? "/" + week.target : "") : "—"}</strong> <span>ngày</span></p>
        {week && <p className="nm-metric-note">Chuỗi {week.streak} tuần{data.workout?.plan && ` · Kế hoạch ${data.workout.plan.done}/${data.workout.plan.total} buổi`}</p>}
      </article>
    </div>
    <div className="nm-dashboard-bottom">
      <section className="nm-card nm-summary-card">
        <div className="nm-section-title"><h2>Bữa ăn trong lịch</h2><Link to="/weekly-plans" aria-label="Mở thực đơn tuần"><Icon name="arrow-up-right" /></Link></div>
        {planItems.length ? <ul className="nm-clean-list">{planItems.map((item) => <li key={item.id}><span className="nm-icon nm-peach"><Icon name="egg-fried" /></span><div><strong>{item.title}</strong><small>{meals[item.mealType] ?? item.mealType}</small></div><span className="nm-status">{item.logged ? "Đã ghi" : "Dự kiến"}</span></li>)}</ul>
          : <div className="nm-empty-row"><span className="nm-icon nm-peach"><Icon name="calendar2-week" /></span><div><strong>{loading ? "Đang tải thực đơn" : "Thực đơn hôm nay"}</strong><p>{data.plans ? "Chưa lên bữa nào cho hôm nay." : "Mở thực đơn tuần để xem bữa theo ngày."}</p></div></div>}
      </section>
      <section className="nm-card nm-summary-card">
        <div className="nm-section-title"><h2>Buổi tập hôm nay</h2><Link to="/workout" aria-label="Mở lịch tập"><Icon name="arrow-up-right" /></Link></div>
        <div className="nm-empty-row"><span className="nm-icon nm-mint"><Icon name="activity" /></span>
          <div><strong>{workout ? workoutStatus[workout.kind] : "Lịch tập"}</strong>
            {workout?.title && <p>{workout.title}{workout.items == null ? "" : ` · ${workout.items} bài · khoảng ${workout.minutes} phút`}</p>}</div>
          {workout?.kind === "IN_PROGRESS" ? <Link to="/workout?view=run">Tiếp tục</Link> : workout?.kind === "SCHEDULED" && workout.sessionId &&
            <Link to={`/workout?view=run&plan=${workout.planId}&slot=${workout.sessionId}`}>Tập buổi này</Link>}
        </div>
      </section>
    </div>
  </div>;
}
