import { useEffect, useState } from "react";
import { productRequest, shiftDate } from "./product-api";
import "./workout-execution.css";

type Summary = {
  aiUsage: { exercise: string; name: string; ratio: number | null }[];
  exercises: { code: string; name: string; variant: string; mode: string; people: number | null; sessions: number | null; sets: number | null }[];
  programs: { code: string; title: string; version: number; active: number | null; completion: number | null; assessment: number | null }[];
};
const ratio = (value: number | null) => value == null ? "—" : Math.round(value * 100) + "%";
export function WorkoutAdminStatistics() {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
  const [range, setRange] = useState({ from: shiftDate(today, -29), to: today });
  const [data, setData] = useState<Summary>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    setData(undefined);
    productRequest<{ data: Summary }>("/api/admin/workout/statistics?" + new URLSearchParams(range), { signal: controller.signal })
      .then(result => setData(result.data)).catch(cause => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [range]);
  return <div className="workout-stack"><h1>Thống kê Vận động</h1>
    <div className="workout-controls">
      <label>Từ ngày <input type="date" value={range.from} onChange={event => { if (event.target.value) setRange({ ...range, from: event.target.value }); }} /></label>
      <label>Đến ngày <input type="date" value={range.to} onChange={event => { if (event.target.value) setRange({ ...range, to: event.target.value }); }} /></label>
    </div>
    {error ? <p role="alert">{error}</p> : !data ? <p>Đang tải…</p> : <>
      <section className="nm-card workout-panel"><h2>Bài tập theo lượt dùng</h2>
        {!data.exercises.length ? <p>Chưa có dữ liệu.</p> : <div className="nm-admin-table-wrap"><table className="nm-admin-table">
          <thead><tr><th>Bài và biến thể</th><th>Chế độ</th><th>Người tập</th><th>Buổi</th><th>Hiệp</th></tr></thead>
          <tbody>{data.exercises.map(row => <tr key={row.code}><th>{row.name} · {row.variant}</th><td>{row.mode === "AI" ? "AI" : "Thông thường"}</td>
            <td>{row.people ?? "< 3"}</td><td>{row.sessions ?? "—"}</td><td>{row.sets ?? "—"}</td></tr>)}</tbody>
        </table></div>}
      </section>
      <section className="nm-card workout-panel"><h2>Tỷ lệ dùng AI theo bài chính</h2>
        {!data.aiUsage.length ? <p>Chưa có dữ liệu.</p> :
          <ul>{data.aiUsage.map(row => <li key={row.exercise}>{row.name} · {ratio(row.ratio)}</li>)}</ul>}
      </section>
      <section className="nm-card workout-panel"><h2>Chương trình mẫu</h2>
        {!data.programs.length ? <p>Chưa có dữ liệu.</p> : <div className="nm-admin-table-wrap"><table className="nm-admin-table">
          <thead><tr><th>Chương trình</th><th>Đang theo</th><th>Hoàn thành</th><th>Đạt kiểm tra</th></tr></thead>
          <tbody>{data.programs.map(row => <tr key={row.code}><th>{row.title} · bản {row.version}</th>
            <td>{row.active ?? "< 3"}</td><td>{ratio(row.completion)}</td><td>{ratio(row.assessment)}</td></tr>)}</tbody>
        </table></div>}
      </section>
    </>}
  </div>;
}
