import { DateField, ChoiceField } from "./nutri-controls";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import { dateInVietnam, productRequest } from "./product-api";
import type { Account } from "./product-api";
import { Icon } from "./today";
import { GoogleAccount } from "./account-a/google-account";
import { sessionWhen } from "./account-a/models";

type Profile = { name: string | null; birth_date: string | null; height_cm: number | null; weight_kg: number | null; activity_level: string | null; dietary_preferences: string[]; allergies: string[]; health_conditions?: string[]; health_avoid_tags?: string[] };
const emptyProfile: Profile = { name: null, birth_date: null, height_cm: null, weight_kg: null, activity_level: null, dietary_preferences: [], allergies: [] };
type LoginMode = "login" | "register" | "request" | "reset" | "verify";
type DeviceSession = { id: string; device: string; current: boolean; last_seen?: string | number };

export function AccountPage({ account, onAccount, onSignedIn, returnTo, resetCode = "", onResetComplete, passwordResetDone }: {
  account: Account | null; onAccount: (account: Account | null) => void; onSignedIn: (needsProfile?: boolean) => void; returnTo: string | null;
  resetCode?: string; onResetComplete: () => void; passwordResetDone?: boolean;
}) {
  const [profile, setProfile] = useState<Profile>(emptyProfile);
  const [profileReady, setProfileReady] = useState(false);
  const [pending] = useState(() => {
    try { const value = JSON.parse(sessionStorage.getItem("nutrimate:email-verification") || "null"); return value && Date.now() - value.created < 600000 ? value as { email: string; challenge_id: string; created: number } : null; } catch { return null; }
  });
  const [email, setEmail] = useState(pending?.email || "");
  const [challengeId, setChallengeId] = useState(pending?.challenge_id || "");
  const [verificationCode, setVerificationCode] = useState("");
  const [resendAt, setResendAt] = useState(pending ? pending.created + 60000 : 0);
  const [secondsLeft, setSecondsLeft] = useState(0);
  useEffect(() => { const update = () => setSecondsLeft(Math.max(0, Math.ceil((resendAt - Date.now()) / 1000))); update(); const timer = setInterval(update, 1000); return () => clearInterval(timer); }, [resendAt]);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState(resetCode);
  const [mode, setMode] = useState<LoginMode>(resetCode ? "reset" : pending ? "verify" : "login");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(passwordResetDone ? "Đã cập nhật mật khẩu. Bạn có thể đăng nhập lại." : "");
  const [failure, setFailure] = useState("");
  const [devices, setDevices] = useState<DeviceSession[]>([]);
  const [nextPassword, setNextPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [nextConfirmation, setNextConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const running = useRef(false);

  useEffect(() => {
    if (!account) return;
    const controller = new AbortController();
    productRequest<Profile>("/api/profile", { signal: controller.signal }).then((profile) => {
      setProfile(profile);
      setProfileReady(true);
    }).catch((error: Error) => { if (!controller.signal.aborted) setFailure(error.message); });
    productRequest<DeviceSession[]>("/api/auth/sessions", { signal: controller.signal }).then(setDevices)
      .catch((error: Error) => { if (!controller.signal.aborted) setFailure(error.message); });
    return () => controller.abort();
  }, [account]);

  async function action(work: () => Promise<void>) {
    if (running.current) return;
    running.current = true; setBusy(true); setFailure(""); setMessage("");
    try { await work(); }
    catch (error) { setFailure(error instanceof Error ? error.message : "Yêu cầu chưa hoàn tất."); }
    finally { running.current = false; setBusy(false); }
  }

  function acceptVerification(result: { challenge_id: string; message: string }) {
    const created = Date.now(); setChallengeId(result.challenge_id); setResendAt(created + 60000); setMode("verify"); setVerificationCode(""); setPassword(""); setConfirmation(""); setMessage(result.message);
    sessionStorage.setItem("nutrimate:email-verification", JSON.stringify({ email: email.trim().toLowerCase(), challenge_id: result.challenge_id, created }));
  }
  function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void action(async () => {
      if (mode === "verify") {
        await productRequest("/api/auth/email/verify", { method: "POST", body: JSON.stringify({ email, code: verificationCode, challenge_id: challengeId }) });
        sessionStorage.removeItem("nutrimate:email-verification"); setChallengeId(""); setMode("login"); setVerificationCode(""); setMessage("Gmail đã được xác thực. Bạn có thể đăng nhập."); return;
      }
      if (mode === "request") {
        await productRequest("/api/auth/password/reset/request", { method: "POST", body: JSON.stringify({ email }) });
        setMode("reset"); setMessage("Nếu email thuộc một tài khoản, mã đặt lại sẽ được gửi tới email đó.");
        return;
      }
      if ((mode === "register" || mode === "reset") && password !== confirmation) throw new Error("Hai mật khẩu phải giống nhau.");
      if (mode === "reset") {
        await productRequest("/api/auth/password/reset/confirm", { method: "POST", body: JSON.stringify({ token: code, new_password: password }) });
        onAccount(null); onResetComplete();
        setMode("login"); setCode(""); setPassword(""); setMessage("Đã cập nhật mật khẩu. Bạn có thể đăng nhập lại.");
        return;
      }
      if (mode === "register") {
        const result = await productRequest<{ challenge_id: string; message: string }>("/api/auth/register", { method: "POST", body: JSON.stringify({ email, password, client: "web", device: "NutriMate" }) });
        acceptVerification(result); return;
      }
      const result = await productRequest<Account>(`/api/auth/${mode}`, { method: "POST", body: JSON.stringify({ email, password, client: "web", device: "NutriMate" }) });
      setPassword("");
      const details = await productRequest<Profile>("/api/profile");
      onAccount(result); onSignedIn(!Object.values(details).some(value => Array.isArray(value) ? value.length > 0 : value !== null));
    });
  }

  const labels = { login: "Đăng nhập", register: "Tạo tài khoản", request: "Gửi mã đặt lại", reset: "Đặt lại mật khẩu", verify: "Xác thực Gmail" };
  return <div className="nm-account">
    <div className="nm-title"><div><h1>{account ? "Hồ sơ" : labels[mode]}</h1><p>{account ? account.email : "Dùng tài khoản NutriMate trên web và Android."}</p></div></div>
    {failure && <p className="nm-feedback nm-feedback-error" role="alert">{failure}</p>}
    {message && <p className="nm-feedback" role="status">{message}</p>}
    {account ? <>
      {profileReady && !profile.name && !profile.height_cm && !profile.weight_kg && <p className="nm-feedback">Bước 1: lưu hồ sơ bên dưới. Bước 2: đặt mục tiêu và lịch tập.</p>}
      <div className="nm-account-grid">
        <form className="nm-card nm-form" onSubmit={(event) => {
          event.preventDefault(); void action(async () => {
            const clean = (lines: string[]) => lines.map((value) => value.trim()).filter(Boolean);
            const result = await productRequest<Profile>("/api/profile", { method: "PUT", body: JSON.stringify({ ...profile,
              dietary_preferences: clean(profile.dietary_preferences), allergies: clean(profile.allergies),
              health_conditions: profile.health_conditions && clean(profile.health_conditions),
              health_avoid_tags: profile.health_avoid_tags && clean(profile.health_avoid_tags) }) });
            setProfile(result); setMessage("Đã lưu hồ sơ. Bạn có thể tiếp tục đặt mục tiêu và lịch tập.");
          });
        }}>
          <h2>Thông tin cá nhân</h2>
          <label>Họ và tên<input autoComplete="name" maxLength={100} value={profile.name ?? ""} onChange={(event) => setProfile({ ...profile, name: event.target.value || null })} /></label>
          <label>Ngày sinh<DateField aria-label="Ngày sinh" max={dateInVietnam()} value={profile.birth_date ?? ""} onChange={(event) => setProfile({ ...profile, birth_date: event.target.value || null })} /></label>
          <div className="nm-fields-row"><label>Chiều cao (cm)<input type="number" step="0.1" min="1" max="300" value={profile.height_cm ?? ""} onChange={(event) => setProfile({ ...profile, height_cm: event.target.valueAsNumber || null })} /></label><label>Cân nặng (kg)<input type="number" step="0.1" min="1" max="700" value={profile.weight_kg ?? ""} onChange={(event) => setProfile({ ...profile, weight_kg: event.target.valueAsNumber || null })} /></label></div>
          <label>Mức vận động<ChoiceField aria-label="Mức vận động" value={profile.activity_level ?? ""} onChange={(event) => setProfile({ ...profile, activity_level: event.target.value || null })}><option value="">Chưa chọn</option><option value="sedentary">Ít vận động</option><option value="light">Nhẹ</option><option value="moderate">Vừa</option><option value="high">Cao</option><option value="very_high">Rất cao</option></ChoiceField></label>
          <label>Sở thích ăn uống (mỗi mục một dòng)<textarea rows={2} value={profile.dietary_preferences.join("\n")} onChange={(event) => setProfile({ ...profile, dietary_preferences: event.target.value.split("\n") })} /></label>
          <label>Thành phần dị ứng (mỗi mục một dòng)<textarea rows={2} value={profile.allergies.join("\n")} onChange={(event) => setProfile({ ...profile, allergies: event.target.value.split("\n") })} /></label>
          {profile.health_conditions && <label>Tình trạng sức khỏe đã xác định (mỗi mục một dòng)<textarea rows={2} value={profile.health_conditions.join("\n")} onChange={(event) => setProfile({ ...profile, health_conditions: event.target.value.split("\n") })} /></label>}
          {profile.health_avoid_tags && <label>Thành phần cần tránh theo chỉ định (mỗi mục một dòng)<textarea rows={2} value={profile.health_avoid_tags.join("\n")} onChange={(event) => setProfile({ ...profile, health_avoid_tags: event.target.value.split("\n") })} /></label>}
          <button className="nm-button nm-button-primary" disabled={busy || !profileReady}>Lưu hồ sơ</button>
          <Link className="nm-button nm-button-secondary" to="/goals">Tiếp tục: mục tiêu và lịch tập</Link>
        </form>
        <div className="nm-card nm-form">
          <h2>Tài khoản</h2><GoogleAccount account={account} /><Link to="/goals" className="nm-setting"><Icon name="bullseye" /> Mục tiêu dinh dưỡng <Icon name="chevron-right" /></Link>
          <Link to="/notifications" className="nm-setting"><Icon name="bell" /> Thông báo và lịch nhắc <Icon name="chevron-right" /></Link>
          <button type="button" className="nm-button nm-button-secondary" disabled={busy} onClick={() => void action(async () => {
            await productRequest("/api/auth/logout", { method: "POST" });
            sessionStorage.removeItem("nutrilife.pending-food"); onAccount(null); setProfile(emptyProfile); setProfileReady(false);
          })}><Icon name="box-arrow-right" /> Đăng xuất</button>
          <h2>Thiết bị đăng nhập</h2><button type="button" className="nm-text-button" disabled={busy} onClick={() => void action(async () => setDevices(await productRequest<DeviceSession[]>("/api/auth/sessions")))}>Làm mới thiết bị</button>
          <ul className="nm-clean-list">{devices.map((session) => <li key={session.id}><div><strong>{session.device}</strong>{session.current && <small>Phiên hiện tại</small>}{session.last_seen && <small>Hoạt động: {sessionWhen(session.last_seen)}</small>}</div>{!session.current && <button className="nm-text-button" type="button" disabled={busy} onClick={() => void action(async () => {
            await productRequest(`/api/auth/sessions/${encodeURIComponent(session.id)}`, { method: "DELETE" });
            setDevices((value) => value.filter((item) => item.id !== session.id));
          })}>Thu hồi phiên</button>}</li>)}</ul>
          <details><summary>Đổi mật khẩu</summary>
            <form className="nm-form nm-form-inset" onSubmit={(event) => { event.preventDefault(); void action(async () => {
              if (nextPassword !== nextConfirmation) throw new Error("Hai mật khẩu mới phải giống nhau.");
              await productRequest("/api/auth/password/change", { method: "POST", body: JSON.stringify({ current_password: password, new_password: nextPassword }) });
              setPassword(""); setNextPassword(""); setNextConfirmation(""); setDevices((sessions) => sessions.filter(({ current }) => current)); setMessage("Đã đổi mật khẩu và thu hồi các phiên khác.");
            }); }}>
              <label>Mật khẩu hiện tại<input type={showPassword ? "text" : "password"} autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
              <label>Mật khẩu mới<input type={showPassword ? "text" : "password"} autoComplete="new-password" minLength={10} maxLength={128} required value={nextPassword} onChange={(event) => setNextPassword(event.target.value)} /></label>
              <label>Nhập lại mật khẩu mới<input type={showPassword ? "text" : "password"} autoComplete="new-password" minLength={10} maxLength={128} required value={nextConfirmation} onChange={event => setNextConfirmation(event.target.value)} /></label>
              <button type="button" aria-pressed={showPassword} className="nm-text-button" onClick={() => setShowPassword(!showPassword)}>{showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}</button>
              <button className="nm-button nm-button-secondary" disabled={busy}>Lưu mật khẩu mới</button>
            </form>
          </details>
        </div>
      </div>
    </> : <form className="nm-card nm-form nm-sign-in" onSubmit={login}>
      {(mode === "login" || mode === "register") && <GoogleAccount account={null} />}
      {mode !== "reset" && <label>Email<input required type="email" autoComplete="email" readOnly={mode === "verify"} placeholder="ten@gmail.com" value={email} onChange={(event) => setEmail(event.target.value)} /></label>}
      {mode === "register" && <small>Chỉ đăng ký bằng @gmail.com. Cần nhập mã gửi đến Gmail trước khi đăng nhập.</small>}
      {mode === "verify" && <><label>Mã xác thực Gmail<input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} value={verificationCode} onChange={event => setVerificationCode(event.target.value.replace(/\D/g, ""))} /></label><small>Mã gồm 6 chữ số, hiệu lực 10 phút. Kiểm tra cả mục Thư rác.</small><button type="button" className="nm-text-button" disabled={busy || secondsLeft > 0} onClick={() => void action(async () => acceptVerification(await productRequest<{ challenge_id: string; message: string }>("/api/auth/email/resend", { method: "POST", body: JSON.stringify({ email, challenge_id: challengeId }) })))}>{secondsLeft ? `Gửi lại mã sau ${secondsLeft}s` : "Gửi lại mã"}</button></>}
      {mode === "reset" && <label>Mã đặt lại<input required minLength={20} autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value)} /></label>}
      {mode !== "request" && mode !== "verify" && <label>{mode === "reset" ? "Mật khẩu mới" : "Mật khẩu"}<input required type={showPassword ? "text" : "password"} minLength={10} maxLength={128} autoComplete={mode === "login" ? "current-password" : "new-password"} value={password} onChange={(event) => setPassword(event.target.value)} /></label>}
      {(mode === "register" || mode === "reset") && <label>Nhập lại mật khẩu<input required type={showPassword ? "text" : "password"} autoComplete="new-password" minLength={10} maxLength={128} value={confirmation} onChange={e => setConfirmation(e.target.value)} /></label>}
      {mode !== "request" && mode !== "verify" && <button type="button" aria-pressed={showPassword} className="nm-text-button" onClick={() => setShowPassword(!showPassword)}>{showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}</button>}
      {mode !== "login" && mode !== "request" && mode !== "verify" && <small>Mật khẩu dùng ít nhất 10 ký tự.</small>}
      <button className="nm-button nm-button-primary" disabled={busy}>{busy ? "Đang xử lý…" : labels[mode]}</button>
      {mode === "login" ? <div className="nm-text-actions"><button type="button" onClick={() => setMode("register")}>Tạo tài khoản</button><button type="button" onClick={() => setMode("request")}>Quên mật khẩu?</button><button type="button" disabled={busy} onClick={() => void action(async () => acceptVerification(await productRequest<{ challenge_id: string; message: string }>("/api/auth/email/request", { method: "POST", body: JSON.stringify({ email, password }) })))}>Nhận mã xác thực Gmail</button></div> : <button className="nm-text-button" type="button" onClick={() => setMode("login")}>Quay về đăng nhập</button>}
      {returnTo && <Link to="/">Quay về Hôm nay</Link>}
    </form>}
  </div>;
}
