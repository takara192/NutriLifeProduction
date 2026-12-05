import { cancelConfirmation, NutriConfirmationHost } from "./nutri-controls";
import { lazy, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { RecipeList } from "./recipes/recipe-list";
import { RecipeDetailPage } from "./recipes/recipe-detail";
import { EditRecipePage, RecipeForm } from "./recipes/recipe-form";
import { configureApiWriteProtection } from "./recipes/api";
import { WeeklyPlansPage } from "./weekly-plans/weekly-plans-page";
import { ShoppingPage } from "./shopping/shopping-page";
import { AccountPage } from "./account-page";
import { GoalsPage, NotificationsPage } from "./account-tools";
import { Today, Icon } from "./today";
import { ProgressPage } from "./progress-page";
import { PlanMeal } from "./plan-meal";
import { ProductError, productRequest } from "./product-api";
import type { Account } from "./product-api";
import "./main.css";
import "./product.css";

const AdminShell = lazy(() => import("./admin-shell").then(({ AdminShell }) => ({ default: AdminShell })));

const Nutrition = lazy(() => import("./module-views").then(({ Nutrition }) => ({ default: Nutrition })));
const Workout = lazy(() => import("./module-views").then(({ Workout }) => ({ default: Workout })));
const WorkoutLibrary = lazy(() => import("./workout-library").then(({ WorkoutLibrary }) => ({ default: WorkoutLibrary })));

const sections = [
  { path: "/", label: "Hôm nay", icon: "house-door", matches: ["/"] },
  { path: "/nutrition", label: "Dinh dưỡng", icon: "egg-fried", matches: ["/nutrition", "/diary", "/meal-ai"] },
  { path: "/weekly-plans", label: "Kế hoạch", icon: "calendar2-week", matches: ["/weekly-plans", "/recipes", "/shopping"] },
  { path: "/workout", label: "Vận động", icon: "activity", matches: ["/workout"] },
  { path: "/progress", label: "Tiến độ", icon: "bar-chart-line", matches: ["/progress"] },
];

const matches = (target: string, path: string) => path === target || target !== "/" && path.startsWith(target + "/");
configureApiWriteProtection(() => ({ "X-NutriMate-Client": "web" }));

function PlansNavigation() {
  return <nav className="nm-subnav" aria-label="Kế hoạch"><NavLink to="/weekly-plans">Thực đơn tuần</NavLink><NavLink to="/recipes">Công thức</NavLink><NavLink to="/shopping">Mua sắm</NavLink></nav>;
}

function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const isAdminArea = location.pathname === "/admin" || location.pathname.startsWith("/admin/");
  const [account, setAccount] = useState<Account | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [restoreError, setRestoreError] = useState("");
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!account || isAdminArea) { setUnread(0); return; }
    const controller = new AbortController();
    const refresh = () => { if (document.visibilityState !== "hidden") productRequest<{ total: number }>("/api/notifications?status=unread&page_size=1", { signal: controller.signal }).then(data => setUnread(data.total)).catch(() => {}); };
    refresh(); const timer = setInterval(refresh, 60000); window.addEventListener("nutrimate:inbox-updated", refresh); document.addEventListener("visibilitychange", refresh);
    return () => { controller.abort(); clearInterval(timer); window.removeEventListener("nutrimate:inbox-updated", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [account?.id, isAdminArea]);
  useEffect(() => { cancelConfirmation(); }, [location.pathname]);
  useEffect(() => {
    const controller = new AbortController();
    productRequest<Account>("/api/auth/me", { signal: controller.signal }).then(setAccount).catch((error: unknown) => {
      if (!controller.signal.aborted && (!(error instanceof ProductError) || error.status !== 401)) setRestoreError("Chưa kết nối được dịch vụ tài khoản.");
    }).finally(() => { if (!controller.signal.aborted) setRestoring(false); });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const expire = () => {
      cancelConfirmation();
      sessionStorage.removeItem("nutrilife.pending-food");
      setAccount(null);
    };
    window.addEventListener("nutrimate:session-expired", expire);
    return () => window.removeEventListener("nutrimate:session-expired", expire);
  }, []);

  useEffect(() => {
    if (restoring || location.pathname !== "/account" || sessionStorage.getItem("nutrimate:auth-return") !== "/admin") return;
    sessionStorage.removeItem("nutrimate:auth-return");
    navigate("/admin/login" + location.search, { replace: true });
  }, [restoring, location.pathname, location.search, navigate]);

  const section = sections.find(({ matches: paths }) => paths.some((path) => matches(path, location.pathname)));
  const current = section?.label ?? (location.pathname === "/notifications" ? "Thông báo" : "Tài khoản");
  const nextSection = new URLSearchParams(location.search).get("next");
  const reset = new URLSearchParams(location.search).get("reset");
  const resetCode = typeof location.state?.resetCode === "string" ? location.state.resetCode : "";
  const returnPaths: Record<string, string> = { notifications: "/notifications", goals: "/goals", nutrition: "/nutrition?add=meal", workout: "/workout", "workout/library": "/workout/library", "weekly-plans": "/weekly-plans", progress: "/progress", admin: "/admin" };
  const returnPathBase = nextSection && Object.hasOwn(returnPaths, nextSection) ? returnPaths[nextSection] : "/";
  const notification = new URLSearchParams(location.search).get("notification");
  const notificationId = notification && /^[\w-]{1,128}$/.test(notification) ? notification : null;
  const returnPath = returnPathBase === "/notifications" && notificationId ? `/notifications?notification=${encodeURIComponent(notificationId)}` : returnPathBase;
  const privateView = (content: React.ReactNode) => restoring ? <p className="nm-loading" role="status">Đang kiểm tra phiên đăng nhập…</p> : account ? content : <div className="nm-signed-out"><div className="nm-title"><div><h1>{current}</h1><p>Mở dữ liệu cá nhân của bạn trên NutriMate.</p></div></div><section className="nm-card nm-form"><span className="nm-icon nm-mint"><Icon name="person-lock" /></span><h2>Đăng nhập để tiếp tục</h2>{restoreError && <p role="status">{restoreError}</p>}<Link className="nm-button nm-button-primary" to={`/account?next=${location.pathname === "/workout/library" ? "workout/library" : section?.path.slice(1) || location.pathname.slice(1)}${notificationId ? `&notification=${encodeURIComponent(notificationId)}` : ""}`}>Đăng nhập</Link></section></div>;
  const accountStatus = (value: Account | null) => { setAccount(value); setRestoreError(""); };

  if (isAdminArea) return <Suspense fallback={<p className="nm-loading" role="status">Đang mở khu vực quản trị…</p>}><Routes><Route path="/admin/*" element={<AdminShell account={account} onAccount={accountStatus} restoring={restoring} restoreError={restoreError} />} /></Routes></Suspense>;
  if (location.pathname === "/account" && nextSection === "admin") return <Navigate to="/admin/login" replace />;

  return <div className="nm-shell">
    <a className="nm-skip" href="#main-content">Đến nội dung</a>
    <aside className="nm-sidebar">
      <Link className="nm-brand" to="/"><span><Icon name="heart-pulse-fill" /></span>Nutri<b>Mate</b></Link>
      <nav className="nm-navigation" aria-label="Điều hướng chính">{sections.map((item) => <Link key={item.path} className={section === item ? "nm-nav-item selected" : "nm-nav-item"} to={item.path} aria-current={section === item ? "page" : undefined}><Icon name={item.icon} /><span>{item.label}</span></Link>)}</nav>
      <Link className="nm-sidebar-profile" to="/account"><span className="nm-avatar"><Icon name="person" /></span><span><strong>{account ? "Hồ sơ của tôi" : "Tài khoản"}</strong><small>{account?.email ?? "Đăng nhập"}</small></span><Icon name="chevron-right" /></Link>
    </aside>
    <div className="nm-workspace">
      <header className="nm-topbar"><div className="nm-topbar-inner">
        <Link className="nm-brand nm-mobile-brand" to="/"><span><Icon name="heart-pulse-fill" /></span>Nutri<b>Mate</b></Link>
        <span className="nm-breadcrumb">NutriMate <Icon name="chevron-right" /> <strong>{current}</strong></span>
        <div className="nm-top-actions">{account?.role === "admin" && <Link className="nm-top-icon" to="/admin" aria-label="Mở không gian quản trị" title="Mở không gian quản trị"><Icon name="shield-lock" /></Link>}<Link className="nm-top-icon" to="/notifications" aria-label="Thông báo"><Icon name="bell" />{unread > 0 && <span className="nm-a-badge" aria-label={`${unread} thông báo chưa đọc`}>{unread > 99 ? "99+" : unread}</span>}</Link><Link className="nm-top-profile" to="/account" aria-label={account ? "Hồ sơ" : "Đăng nhập"}><span className="nm-avatar"><Icon name="person" /></span><span>{account ? "Hồ sơ" : "Đăng nhập"}</span></Link></div>
      </div></header>
      <main className="nm-main" id="main-content" key={account?.id ?? "guest"}>
        {current === "Kế hoạch" && <PlansNavigation />}
        <Suspense fallback={<p className="nm-loading" role="status">Đang tải màn hình…</p>}>
          <Routes>
            <Route path="/" element={notificationId ? <Navigate to={`/notifications?notification=${encodeURIComponent(notificationId)}`} replace /> : reset && /^[\w-]{20,128}$/.test(reset) ? <Navigate to="/account" replace state={{ resetCode: reset }} /> : <Today account={account} />} />
            <Route path="/nutrition/*" element={privateView(<Nutrition />)} />
            <Route path="/nutrition/plan-drafts/:id" element={privateView(<PlanMeal />)} />
            <Route path="/diary" element={privateView(<Nutrition />)} />
            <Route path="/meal-ai" element={privateView(<Nutrition />)} />
            <Route path="/workout" element={privateView(<Workout />)} />
            <Route path="/workout/library" element={privateView(<WorkoutLibrary />)} />
            <Route path="/progress" element={privateView(<ProgressPage />)} />
            <Route path="/recipes" element={privateView(<RecipeList />)} />
            <Route path="/recipes/new" element={privateView(<RecipeForm />)} />
            <Route path="/recipes/:id" element={privateView(<RecipeDetailPage />)} />
            <Route path="/recipes/:id/edit" element={privateView(<EditRecipePage />)} />
            <Route path="/weekly-plans" element={privateView(<WeeklyPlansPage />)} />
            <Route path="/shopping" element={privateView(<ShoppingPage />)} />
            <Route path="/account" element={<AccountPage key={resetCode ? "reset" : "account"} account={resetCode ? null : account} onAccount={accountStatus} onSignedIn={(needsProfile) => navigate(needsProfile ? "/account?setup=profile" : returnPath, { replace: true })} returnTo={nextSection} resetCode={resetCode} passwordResetDone={location.state?.passwordResetDone === true} onResetComplete={() => navigate("/account", { replace: true, state: { passwordResetDone: true } })} />} />
            <Route path="/goals" element={privateView(<GoalsPage />)} />
            <Route path="/notifications" element={privateView(<NotificationsPage />)} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </main>
    </div>
  </div>;
}

createRoot(document.getElementById("root")!).render(<BrowserRouter><App /><NutriConfirmationHost /></BrowserRouter>);
