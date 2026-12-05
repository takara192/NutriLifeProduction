import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, Navigate, NavLink, useLocation, useNavigate } from "react-router-dom";
import { AdminPage } from "./admin-page";
import { adminSections } from "./admin-navigation";
import { GoogleAccount } from "./account-a/google-account";
import { WorkoutContentAdmin } from "./workout-library";
import { WorkoutAdminStatistics } from "./workout-admin-statistics";
import { Icon } from "./today";
import { productRequest } from "./product-api";
import type { Account } from "./product-api";
import "./admin-shell.css";

type Props = { account: Account | null; onAccount: (account: Account | null) => void; restoring: boolean; restoreError: string };
function Brand() {
  return <Link className="nm-brand" to="/admin"><span><Icon name="heart-pulse-fill" /></span>Nutri<b>Mate</b></Link>;
}
export function AdminShell({ account, onAccount, restoring, restoreError }: Props) {
  const location = useLocation(), navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => {
    if (!menuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setMenuOpen(false); };
    document.addEventListener("keydown", close);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener("keydown", close); };
  }, [menuOpen]);
  const section = adminSections.find(item => location.pathname === `/admin/${item.path}`) ?? adminSections[0];
  async function logout() {
    setBusy(true); setError("");
    try { await productRequest("/api/auth/logout", { method: "POST" }); onAccount(null); navigate("/admin/login", { replace: true }); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  if (restoring || !account || account.role !== "admin") {
    return <div className="nm-shell nm-admin-entry"><header className="nm-topbar"><div className="nm-topbar-inner"><Brand /><Link className="nm-text-button" to="/">Về ứng dụng</Link></div></header><main id="main-content" className="nm-admin-entry-main">
      {restoring ? <p role="status">Đang kiểm tra phiên đăng nhập…</p> : !account ? location.pathname !== "/admin/login" ? <Navigate to="/admin/login" replace state={{ from: location.pathname }} /> : <AdminLogin onAccount={onAccount} restoreError={restoreError} /> : <section className="nm-card nm-form"><span className="nm-icon nm-mint"><Icon name="shield-lock" /></span><h1>Không có quyền quản trị</h1><p>Tài khoản {account.email} chưa được cấp quyền truy cập khu vực này.</p>{error && <p role="alert" className="nm-admin-error">{error}</p>}<button className="nm-button nm-button-primary" disabled={busy} onClick={() => void logout()}>Đăng nhập bằng tài khoản khác</button><Link to="/">Về ứng dụng NutriMate</Link></section>}
    </main></div>;
  }
  if (location.pathname === "/admin/login") return <Navigate to="/admin/overview" replace />;
  return <div className="nm-shell nm-admin-shell"><a className="nm-skip" href="#main-content">Đến nội dung quản trị</a>
    {menuOpen && <button className="nm-admin-menu-overlay" aria-label="Đóng điều hướng quản trị" onClick={() => setMenuOpen(false)} />}
    <aside id="admin-sidebar" className={`nm-sidebar nm-admin-sidebar${menuOpen ? " is-open" : ""}`}><div><Brand /><p className="nm-admin-space-label">KHÔNG GIAN QUẢN TRỊ</p></div>
      <nav className="nm-navigation" aria-label="Điều hướng quản trị">{adminSections.map(item => <NavLink key={item.path} to={`/admin/${item.path}`} onClick={() => setMenuOpen(false)} className={({ isActive }) => `nm-nav-item${isActive ? " selected" : ""}`}><Icon name={item.icon} /><span>{item.label}</span></NavLink>)}</nav>
      <div className="nm-admin-sidebar-footer"><div className="nm-sidebar-profile"><span className="nm-avatar"><Icon name="shield-check" /></span><span><strong>Quản trị viên</strong><small>{account.email}</small></span></div><button className="nm-button nm-admin-logout" disabled={busy} onClick={() => void logout()}><Icon name="box-arrow-right" />{busy ? "Đang đăng xuất…" : "Đăng xuất"}</button></div>
    </aside><div className="nm-workspace"><header className="nm-topbar"><div className="nm-topbar-inner"><div className="nm-admin-header-title"><button className="nm-top-icon nm-admin-menu-toggle" aria-label="Mở điều hướng quản trị" aria-controls="admin-sidebar" aria-expanded={menuOpen} onClick={() => setMenuOpen(value => !value)}><Icon name="list" /></button><span className="nm-breadcrumb">Quản trị <Icon name="chevron-right" /><strong>{section.label}</strong></span></div><div className="nm-top-actions"><Link className="nm-button nm-admin-app-link" to="/"><Icon name="arrow-up-right-square" /><span>Về ứng dụng</span></Link><span className="nm-avatar" title={account.email}><Icon name="shield-check" /></span></div></div></header>
      <main id="main-content" className="nm-main" key={account.id}>{error && <p role="alert" className="nm-admin-error">{error}</p>}
        {section.path === "workout-library" ? <WorkoutContentAdmin key="exercises" view="exercises" /> :
          section.path === "workout-programs" ? <WorkoutContentAdmin key="programs" view="programs" /> :
          section.path === "workout-statistics" ? <WorkoutAdminStatistics /> :
            <AdminPage account={account} />}
      </main></div>
  </div>;
}
function AdminLogin({ onAccount, restoreError }: Pick<Props, "onAccount" | "restoreError">) {
  const [email, setEmail] = useState(""), [password, setPassword] = useState(""), [showPassword, setShowPassword] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const navigate = useNavigate(), location = useLocation();
  async function submit(event: FormEvent) {
    event.preventDefault(); if (busy) return; setBusy(true); setError("");
    try {
      const account = await productRequest<Account>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password, client: "web", device: "NutriMate Admin" }) });
      setPassword(""); onAccount(account);
      const previous = typeof location.state?.from === "string" ? location.state.from : "";
      const target = adminSections.some(item => previous === `/admin/${item.path}`) ? previous : "/admin/overview";
      navigate(target, { replace: true });
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <div><div className="nm-title"><div><h1>Đăng nhập quản trị</h1><p>Truy cập không gian quản lý NutriMate.</p></div></div><form className="nm-card nm-form nm-sign-in" onSubmit={event => void submit(event)}>
    {(error || restoreError) && <p role="alert" className="nm-admin-error">{error || restoreError}</p>}<GoogleAccount account={null} /><label>Email<input type="email" required autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} /></label><label>Mật khẩu<input type={showPassword ? "text" : "password"} required minLength={10} maxLength={128} autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} /></label><button type="button" className="nm-text-button" aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)}>{showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}</button><button className="nm-button nm-button-primary" disabled={busy}>{busy ? "Đang đăng nhập…" : "Đăng nhập quản trị"}</button><p className="nm-admin-note">Chỉ tài khoản đã được cấp quyền quản trị mới truy cập được.</p><Link to="/account">Xác thực Gmail, khôi phục mật khẩu hoặc quản lý tài khoản</Link>
  </form></div>;
}
