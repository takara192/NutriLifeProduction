import { useEffect, useRef, useState } from "react";
import type { Account } from "../product-api";
import { productRequest } from "../product-api";
import googleLogo from "../../../account/assets/google-g.png";
const errors: Record<string, string> = {
  gmail_required: "Chỉ chấp nhận tài khoản Google có địa chỉ @gmail.com.",
  cancelled: "Bạn đã hủy đăng nhập Google.", invalid_state: "Yêu cầu Google hết hạn hoặc không khớp trình duyệt. Hãy bắt đầu lại.",
  verification_failed: "Không thể xác minh tài khoản Google. Hãy thử lại.", link_required: "Email đã có tài khoản NutriMate. Hãy đăng nhập bằng mật khẩu rồi liên kết Google tại đây.",
  account_changed: "Thông tin tài khoản vừa thay đổi. Hãy đăng nhập lại.", email_mismatch: "Hãy chọn Google có cùng email với tài khoản NutriMate.", already_linked: "Tài khoản đã liên kết với một Google khác.",
};
export function GoogleAccount({ account }: { account: Account | null }) {
  const [config, setConfig] = useState<{ enabled: boolean; callback_uri: string | null } | null>(null);
  const [identity, setIdentity] = useState<{ linked: boolean; email: string | null } | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const autoStarted = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    productRequest<typeof config>("/api/auth/google/config", { signal: controller.signal }).then(setConfig).catch(() => { if (!controller.signal.aborted) setError("Chưa kiểm tra được đăng nhập Google."); });
    if (account) productRequest<typeof identity>("/api/auth/google/status", { signal: controller.signal }).then(setIdentity).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    const url = new URL(window.location.href); const code = url.searchParams.get("google_error"); const success = url.searchParams.get("google");
    if (code || success) {
      if (code) setError(errors[code] ?? "Đăng nhập Google chưa hoàn tất.");
      else setNotice(url.searchParams.get("google_intent") === "link" ? "Đã liên kết Google." : "Đã đăng nhập bằng Google.");
      for (const key of ["google_error", "google", "google_intent"]) url.searchParams.delete(key);
      window.history.replaceState(window.history.state, "", url.pathname + url.search);
    }
    return () => controller.abort();
  }, [account?.id]);
  async function start() {
    if (busy || !config?.enabled) return;
    setError(""); setNotice("");
    const callback = config.callback_uri ? new URL(config.callback_uri) : null;
    if (callback && callback.hostname !== window.location.hostname) {
      const loopback = ["localhost", "127.0.0.1"];
      if (!account && loopback.includes(callback.hostname) && loopback.includes(window.location.hostname)) {
        const url = new URL(window.location.href); url.hostname = callback.hostname; url.searchParams.set("google_start", "1"); window.location.assign(url); return;
      }
      setError("Google cần cùng địa chỉ trình duyệt với nơi nhận xác minh. Hãy mở " + callback?.hostname + " và đăng nhập NutriMate trước khi liên kết."); return;
    }
    setBusy(true);
    try {
      const result = await productRequest<{ authorization_url: string }>(account ? "/api/auth/google/link/start" : "/api/auth/google/start", { method: "POST", body: JSON.stringify({ client: "web", device: "NutriMate Web" }) });
      const target = new URL(result.authorization_url);
      if (target.protocol !== "https:" || target.hostname !== "accounts.google.com") throw new Error("Địa chỉ xác minh Google chưa hợp lệ.");
      if (!account && window.location.pathname.startsWith("/admin/")) sessionStorage.setItem("nutrimate:auth-return", "/admin");
      window.location.assign(target.href);
    } catch (e) { setError(e instanceof Error ? e.message : "Chưa mở được Google."); setBusy(false); }
  }
  useEffect(() => {
    if (!config?.enabled || account || autoStarted.current || new URLSearchParams(window.location.search).get("google_start") !== "1") return;
    autoStarted.current = true; const url = new URL(window.location.href); url.searchParams.delete("google_start"); window.history.replaceState(window.history.state, "", url.pathname + url.search); void start();
  }, [config, account]);
  return <div className="nm-form nm-form-inset"><h2>{account ? "Tài khoản Google" : "Đăng nhập Google"}</h2>
    {error && <p role="alert" className="nm-feedback nm-feedback-error">{error}</p>}{notice && <p role="status" className="nm-feedback">{notice}</p>}
    {identity?.linked ? <p>Đã liên kết: <strong>{identity.email}</strong></p> : <><button type="button" className="nm-button nm-button-secondary" disabled={busy || !config?.enabled || !!account && !identity} onClick={() => void start()}><img src={googleLogo} width={18} height={18} alt="" />{busy ? "Đang mở Google…" : account ? "Liên kết tài khoản Google" : "Tiếp tục với Google"}</button><small>{config === null ? "Đang kiểm tra…" : !config.enabled ? "Đăng nhập Google chưa khả dụng. Bạn vẫn có thể dùng mật khẩu." : account ? "Chọn Google có cùng email. Tài khoản không tự gộp chỉ vì email trùng." : "Dùng Google hoặc mật khẩu NutriMate."}</small></>}
  </div>;
}
