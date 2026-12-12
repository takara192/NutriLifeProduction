import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { confirmAction } from "./nutri-controls";
import { formatNumber, productRequest } from "./product-api";

type Connection = { available: boolean; connected: boolean; last_synced_at: string | null; sync_status: string | null };
type Activity = { id: string; name: string; sport_type: string; started_at: string; moving_seconds: number; distance_m: number | null; estimated_kcal: number | null };
const endpoint = "/api/workout/strava";
const when = (value: string) => new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

export function StravaPanel() {
  const [search] = useSearchParams();
  const [connection, setConnection] = useState<Connection>();
  const [activities, setActivities] = useState<Activity[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      try {
        const status = await productRequest<Connection>(`${endpoint}/status`, { signal: controller.signal });
        setConnection(status);
        if (status.connected) {
          const result = await productRequest<{ items: Activity[] }>(`${endpoint}/activities`, { signal: controller.signal });
          setActivities(result.items);
        } else setActivities([]);
        setError("");
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Không thể tải dữ liệu Strava.");
      }
    }
    void refresh();
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(); }, 8000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, []);

  async function action(disconnect: boolean) {
    if (disconnect && !await confirmAction("Ngắt liên kết và xóa các buổi lấy từ Strava trên NutriMate?", { action: "Ngắt liên kết", danger: true })) return;
    setBusy(true);
    setError("");
    try {
      if (disconnect) {
        await productRequest(`${endpoint}/connection`, { method: "DELETE" });
        setConnection(previous => previous && { ...previous, connected: false, last_synced_at: null, sync_status: null });
        setActivities([]);
      } else {
        const target = await productRequest<{ authorization_url: string }>(`${endpoint}/connect`, { method: "POST", body: JSON.stringify({ client: "web" }) });
        window.location.assign(target.authorization_url);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Yêu cầu Strava chưa hoàn tất.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="nm-card nm-form">
    <h1>Hoạt động từ Strava</h1>
    {search.get("status") === "error" && !connection?.connected && <p role="alert">Liên kết chưa hoàn tất. Hãy kiểm tra quyền đọc hoạt động khi thử lại.</p>}
    {error && <p role="alert" className="nm-feedback nm-feedback-error">{error}</p>}
    {!connection && !error && <p role="status">Đang tải kết nối…</p>}
    {connection?.connected ? <>
      <p role="status">{connection.sync_status === "reconnect" ? "Cần liên kết lại Strava." : connection.last_synced_at ? `Đồng bộ gần nhất ${when(connection.last_synced_at)}` : connection.sync_status === "error" ? "Đồng bộ đang gặp lỗi." : "Đang đồng bộ hoạt động từ Strava…"}</p>
      <div className="nm-text-actions">
        {(connection.sync_status === "error" || connection.sync_status === "reconnect") && <button type="button" className="nm-button" disabled={busy} onClick={() => void action(false)}>Liên kết lại</button>}
        <button type="button" className="nm-button nm-button-secondary" disabled={busy} onClick={() => void action(true)}>Ngắt liên kết</button>
      </div>
      {activities.length ? <ul className="nm-clean-list">{activities.map(item => <li key={item.id}>
        <div><strong>{item.name}</strong><small>{when(item.started_at)} · {formatNumber(item.moving_seconds / 60, 1)} phút vận động</small></div>
        <div>{item.distance_m !== null && <small>{formatNumber(Number(item.distance_m) / 1000, 1)} km</small>}
          <small>{item.estimated_kcal === null ? "Chưa đủ dữ liệu kcal" : `${formatNumber(item.estimated_kcal, 1)} kcal ước tính`}</small></div>
      </li>)}</ul> : <p>Chưa có hoạt động Strava sẵn sàng để hiển thị.</p>}
    </> : connection?.available ? <>
      <p>Cho phép NutriMate đọc và tự đồng bộ các hoạt động từ tài khoản Strava của bạn.</p>
      <button type="button" className="nm-button nm-button-primary" disabled={busy} onClick={() => void action(false)}>Kết nối Strava</button>
    </> : connection && <p>Kết nối Strava chưa được cấu hình.</p>}
  </section>;
}
