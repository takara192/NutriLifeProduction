import { useEffect, useState } from "react";
import { api, ApiError, displayNumber } from "./api";
import type { Nutrients, Preview } from "./api";

export function useRecipeData<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    setError(null);
    setLoading(true);
    void api<T>(path, { signal: request.signal }).then((result) => {
      if (!request.signal.aborted) setData(result);
    }).catch((failure: ApiError) => {
      if (!request.signal.aborted) setError(failure);
    }).finally(() => {
      if (!request.signal.aborted) setLoading(false);
    });
    return () => request.abort();
  }, [path, attempt]);
  return { data, error, loading, retry: () => setAttempt((count) => count + 1) };
}

export function DemoSession({ onChange }: { onChange: () => void }) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  async function login(account: "demo1" | "demo2") {
    setPending(true);
    setMessage("");
    try {
      await api<void>("/dev/session", { method: "POST", data: { account } });
      onChange();
    } catch {
      setMessage("Chế độ demo chưa sẵn sàng. Kiểm tra cấu hình C1_DEV_FIXTURES của backend.");
    } finally {
      setPending(false);
    }
  }
  return <div className="demo-session">
    <button className="button secondary compact" disabled={pending} onClick={() => void login("demo1")}>Demo 1</button>
    <button className="button secondary compact" disabled={pending} onClick={() => void login("demo2")}>Demo 2</button>
    {message && <span className="form-error" role="alert">{message}</span>}
  </div>;
}

export function LoadError({ error, retry, subject = "công thức" }: { error: ApiError; retry: () => void; subject?: string }) {
  if (error.status === 401) {
    return <div className="panel notice" role="status">
      <h2>Đăng nhập để xem {subject}</h2>
      {import.meta.env.DEV && <DemoSession onChange={retry} />}
    </div>;
  }
  return <div className="panel notice" role="alert">
    <h2>{error.status === 404 ? "Không tìm thấy" : "Không thể tải dữ liệu"}</h2>
    <p>{error.message}</p>
    {error.status !== 404 && <button className="button secondary" onClick={retry}>Thử lại</button>}
  </div>;
}

const nutrients = [
  { key: "energyKcal", label: "Năng lượng", unit: "kcal" }, { key: "proteinG", label: "Protein", unit: "g" },
  { key: "carbG", label: "Carb", unit: "g" }, { key: "fatG", label: "Chất béo", unit: "g" },
] as const;

export function Nutrition({ preview }: { preview: Pick<Preview, "totals" | "perServing"> }) {
  function value(source: Nutrients, key: typeof nutrients[number]["key"], unit: string) {
    return source[key] === null ? "—" : `${displayNumber(source[key])} ${unit}`;
  }
  return <table className="nutrition-table">
    <thead><tr><th scope="col">Dinh dưỡng</th><th scope="col">Tổng</th><th scope="col">Mỗi phần</th></tr></thead>
    <tbody>{nutrients.map(({ key, label, unit }) => <tr key={key}>
      <th scope="row">{label}</th><td>{value(preview.totals, key, unit)}</td><td>{value(preview.perServing, key, unit)}</td>
    </tr>)}</tbody>
  </table>;
}
