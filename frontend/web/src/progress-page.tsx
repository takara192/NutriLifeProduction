import { ChoiceField } from "./nutri-controls";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { dateInVietnam, formatNumber, productRequest, shiftDate, weekOf } from "./product-api";
import { Icon } from "./today";
import { TrainingProgress } from "./training";

type Report = {
  workoutCount: number; recordedDurationSeconds: number; recordedDayCount: number;
  days: { date: string; workoutCount: number; recordedDurationSeconds: number }[];
};
type Answer = { message: string; evidence: History[]; truncated: boolean };
type Day = { date: string; mealCount: number; calories: number | null; plannedCalories: string | null; targetCalories: string | null };
type Exercise = { id: string; name: string };
type History = { id: string; title: string; startedAt: string; kind?: "GUIDED" | "LEGACY" };
type ExerciseHistory = { workouts: History[]; truncated: boolean; totals: { confirmedReps: number; confirmedSets: number; recordedSeconds: number; cameraSets: number; needsAdjustmentReps: number; unassessedReps: number; qualifiedHoldMs: number; unobservedHoldMs: number } };

function workoutLink(item: History) {
  const id = encodeURIComponent(item.id);
  return item.kind === "GUIDED" ? `/workout?view=journal&entry=${id}` : `/workout#/workouts/${id}`;
}

export function ProgressPage() {
  const [week, setWeek] = useState(() => weekOf(dateInVietnam()));
  const [report, setReport] = useState<Report>();
  const [nutrition, setNutrition] = useState<Day[]>();
  const [loadError, setLoadError] = useState("");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<Answer>();
  const [askError, setAskError] = useState("");
  const [asking, setAsking] = useState(false);
  const [exercise, setExercise] = useState("");
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [history, setHistory] = useState<ExerciseHistory>();
  const [historyError, setHistoryError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    setReport(undefined); setNutrition(undefined); setAnswer(undefined); setLoadError("");
    const load = <T,>(path: string) => productRequest<T>(path, { signal });
    void load<{ data: Report }>(`/api/workout/reports/workouts/weekly?weekStart=${week}`).then(({ data }) => setReport(data)).catch(() => {
      if (!signal.aborted) setLoadError("Chưa tải được báo cáo vận động.");
    });
    void load<{ data: Exercise[] }>("/api/workout/progress/exercises")
      .catch(error => {
        if (error.status !== 404) throw error;
        return load<{ data: Exercise[] }>("/api/workout/exercise-types");
      })
      .then(({ data }) => { if (!signal.aborted) setExercises(data); }).catch(() => {});
    void Promise.allSettled(Array.from({ length: 7 }, (_, index) => {
      const date = shiftDate(week, index);
      return load<{ data: { meals: unknown[]; summary: { calories: number } } }>(`/api/diary?date=${date}`).then(({ data }) => ({ date, mealCount: data.meals.length, calories: data.summary.calories }));
    })).then(async (results) => {
      const plan = await load<{ items: { date: string }[]; days: { date: string; targetKcal: string | null; planned?: { energyKcal?: string } }[] }>(`/api/v1/weekly-plans?week=${week}`).catch(() => null);
      if (signal.aborted) return;
      setNutrition(results.map((result, index) => {
        const date = shiftDate(week, index);
        const day = result.status === "fulfilled" ? result.value : { date, mealCount: 0, calories: null };
        const planned = plan?.days?.find((item) => item.date === date);
        const hasPlan = plan?.items.some((item) => item.date === date);
        return { ...day, plannedCalories: hasPlan ? planned?.planned?.energyKcal ?? null : null, targetCalories: planned?.targetKcal ?? null };
      }));
    });
    return () => controller.abort();
  }, [week]);

  useEffect(() => {
    setHistory(undefined); setHistoryError("");
    if (!exercise) return;
    const controller = new AbortController();
    productRequest<{ data: ExerciseHistory }>(`/api/workout/progress/exercises/${encodeURIComponent(exercise)}?weekStart=${week}`, { signal: controller.signal }).then(({ data }) => setHistory(data)).catch(() => {
      if (!controller.signal.aborted) setHistoryError("Không thể tải lịch sử theo bài tập.");
    });
    return () => controller.abort();
  }, [exercise, week]);

  async function ask(value: string) {
    setAsking(true); setAnswer(undefined); setAskError("");
    try {
      const result = await productRequest<{ data: Answer }>("/api/workout/progress/questions", { method: "POST", body: JSON.stringify({ question: value, weekStart: week }) });
      setAnswer(result.data);
    } catch (error) { setAskError(error instanceof Error ? error.message : "Chưa trả lời được câu hỏi."); }
    finally { setAsking(false); }
  }
  const shortDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("vi-VN", { day: "numeric", month: "numeric", timeZone: "Asia/Ho_Chi_Minh" });
  const max = Math.max(1, ...report?.days.map((day) => day.workoutCount) ?? []);

  return <div className="nm-progress">
    <Link to="/workout?view=progress">Mở thống kê và tiến bộ tập luyện</Link>
    <div className="nm-title"><div><h1>Tiến độ</h1><p>Đối chiếu bữa ăn và buổi tập đã ghi trong tuần.</p></div><div className="nm-week-picker"><button type="button" aria-label="Tuần trước" onClick={() => setWeek(shiftDate(week, -7))}><Icon name="chevron-left" /></button><span>{shortDate(week)} – {shortDate(shiftDate(week, 6))}</span><button type="button" aria-label="Tuần sau" onClick={() => setWeek(shiftDate(week, 7))}><Icon name="chevron-right" /></button></div></div>
    {loadError && <p className="nm-feedback nm-feedback-error" role="alert">{loadError}</p>}
    <TrainingProgress week={week} />
    <div className="nm-dashboard-bottom">
      <section className="nm-card nm-summary-card">
        <div className="nm-section-title"><h2>Vận động trong tuần</h2><Link to="/workout#/progress">Báo cáo theo nguồn <Icon name="arrow-right" /></Link></div>
        <div className="nm-inline-metrics"><span><b>{report?.workoutCount ?? "—"}</b> buổi</span><span><b>{report ? formatNumber(report.recordedDurationSeconds / 60, 1) : "—"}</b> phút đã ghi</span><span><b>{report?.recordedDayCount ?? "—"}</b> ngày có bản ghi</span></div>
        {report && <div className="nm-week-bars" aria-label="Số buổi đã ghi theo ngày">{report.days.map((day, index) => <Link key={day.date} to={`/workout?date=${day.date}`} aria-label={`${shortDate(day.date)}: ${day.workoutCount} buổi`}><strong>{day.workoutCount}</strong><span style={{ height: `${8 + 56 * day.workoutCount / max}px` }} /><small>{["T2", "T3", "T4", "T5", "T6", "T7", "CN"][index]}</small></Link>)}</div>}
        <label className="nm-history-filter">Lịch sử theo bài<ChoiceField aria-label="Bài tập" value={exercise} onChange={(event) => setExercise(event.target.value)}><option value="">Chọn bài tập</option>{exercises.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</ChoiceField></label>
        {historyError && <p role="alert">{historyError}</p>}
        {history && (history.workouts.length ? <>
          <p className="nm-subtle">{history.workouts.length} buổi · {history.totals.confirmedSets} hiệp · {history.totals.confirmedReps} lần xác nhận · {formatNumber(history.totals.recordedSeconds / 60, 1)} phút đã ghi</p>
          {history.totals.cameraSets > 0 && <p className="nm-subtle">{history.totals.cameraSets} hiệp camera. {history.totals.needsAdjustmentReps} lần cần chỉnh, {history.totals.unassessedReps} lần thiếu quan sát.{history.totals.qualifiedHoldMs > 0 && ` Thời gian giữ đủ tiêu chí: ${formatNumber(history.totals.qualifiedHoldMs / 1000, 1)} giây.`}</p>}
          <ul className="nm-evidence">{history.workouts.map((item) => <li key={item.id}><Link to={workoutLink(item)}>{item.title || "Buổi tập đã lưu"} <Icon name="arrow-up-right" /></Link></li>)}</ul>
          {history.truncated && <Link to="/workout">Chỉ tổng hợp 25 buổi mới nhất. Mở nhật ký để xem thêm.</Link>}
        </> : <p className="nm-subtle">Chưa có buổi nào ghi bài này trong tuần.</p>)}
      </section>
      <section className="nm-card nm-summary-card">
        <div className="nm-section-title"><h2>Dinh dưỡng theo ngày</h2><Link to="/goals">Mục tiêu <Icon name="arrow-right" /></Link></div>
        {nutrition ? <ul className="nm-clean-list nm-day-list">{nutrition.map((day) => <li key={day.date}><Link to={`/nutrition?date=${day.date}`}>{shortDate(day.date)}</Link><span>{day.calories === null ? "Chưa tải được" : day.mealCount ? `${formatNumber(day.calories)} kcal đã ghi` : "Chưa ghi bữa"}</span><div><small>{day.plannedCalories !== null ? `${formatNumber(Number(day.plannedCalories))} kcal dự kiến` : "Chưa có kế hoạch"}</small><small>{day.targetCalories !== null ? `${formatNumber(Number(day.targetCalories))} kcal mục tiêu` : "Chưa có mục tiêu"}</small></div></li>)}</ul> : <p role="status">Đang tải nhật ký tuần…</p>}
      </section>
    </div>
    <section className="nm-card nm-summary-card nm-assistant" aria-busy={asking}>
      <div className="nm-section-title"><h2><Icon name="chat-dots" /> Hỏi về tiến độ</h2></div>
      <p className="nm-subtle">Dùng các buổi tập nội bộ trong tuần đang chọn.</p>
      <div className="nm-quick-questions">{["Tôi đã tập bao nhiêu buổi?", "Tôi đã tập bao lâu?", "Lần tập gần nhất là khi nào?"].map((text) => <button type="button" key={text} disabled={asking} onClick={() => { setQuestion(text); void ask(text); }}>{text}</button>)}</div>
      <form className="nm-question-form" onSubmit={(event) => { event.preventDefault(); if (question.trim()) void ask(question.trim()); }}><input aria-label="Câu hỏi về tiến độ" maxLength={250} placeholder="Nhập câu hỏi của bạn" value={question} onChange={(event) => setQuestion(event.target.value)} /><button className="nm-button nm-button-primary" disabled={asking || !question.trim()}>{asking ? "Đang tra cứu…" : "Gửi câu hỏi"}</button></form>
      {askError && <p role="alert" className="nm-feedback-error">{askError}</p>}
      {answer && <div className="nm-answer" role="status"><strong>{answer.message}</strong>{answer.evidence.length > 0 && <ul className="nm-evidence">{answer.evidence.map((item) => <li key={item.id}><Link to={workoutLink(item)}>{item.title || "Buổi tập đã lưu"} <Icon name="arrow-up-right" /></Link></li>)}</ul>}{answer.truncated && <Link to="/workout?view=journal">Mở nhật ký tập luyện</Link>}</div>}
    </section>
  </div>;
}
