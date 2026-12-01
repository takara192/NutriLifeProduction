import { useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { RecipeList } from "./recipes/recipe-list";
import { RecipeDetailPage } from "./recipes/recipe-detail";
import { EditRecipePage, RecipeForm } from "./recipes/recipe-form";
import { DemoSession } from "./recipes/shared";
import { WeeklyPlansPage } from "./weekly-plans/weekly-plans-page";
import { ShoppingPage } from "./shopping/shopping-page";
import { DemoMealDraft } from "./weekly-plans/demo-meal-draft";
import "./main.css";

function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const [sessionVersion, setSessionVersion] = useState(0);
  return <>
    <header className="site-header"><div className="site-header-inner">
      <Link className="brand" to="/recipes">NutriMate</Link>
      <nav className="site-nav" aria-label="Điều hướng chính">
        <NavLink to="/recipes">Công thức</NavLink>
        <NavLink to="/weekly-plans">Thực đơn tuần</NavLink>
        <NavLink to="/shopping">Mua sắm</NavLink>
        {import.meta.env.DEV && <>
          <a href="http://127.0.0.1:5175" target="_blank" rel="noreferrer">Dinh dưỡng</a>
          <a href="http://127.0.0.1:5174" target="_blank" rel="noreferrer">Vận động</a>
          <a href="http://localhost:8081" target="_blank" rel="noreferrer">Tài khoản</a>
        </>}
      </nav>
      {import.meta.env.DEV && <details className="dev-menu">
        <summary>Đổi tài khoản demo</summary>
        <DemoSession onChange={() => {
          setSessionVersion((value) => value + 1);
          if (location.pathname !== "/weekly-plans") navigate("/recipes");
        }} />
      </details>}
    </div></header>
    <main className="page" key={sessionVersion}>
      <Routes>
        <Route path="/recipes" element={<RecipeList />} />
        <Route path="/recipes/new" element={<RecipeForm />} />
        <Route path="/recipes/:id" element={<RecipeDetailPage />} />
        <Route path="/recipes/:id/edit" element={<EditRecipePage />} />
        <Route path="/weekly-plans" element={<WeeklyPlansPage />} />
        <Route path="/shopping" element={<ShoppingPage />} />
        {import.meta.env.DEV && <Route path="/dev/meal-drafts/:id" element={<DemoMealDraft />} />}
        <Route path="*" element={<Navigate to="/recipes" replace />} />
      </Routes>
    </main>
  </>;
}

createRoot(document.getElementById("root")!).render(<BrowserRouter><App /></BrowserRouter>);
