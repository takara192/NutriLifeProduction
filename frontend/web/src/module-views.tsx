import { Link, NavLink, useLocation } from "react-router-dom";
import FoodCatalog from "../../nutrition/src/App.jsx";
import Diary from "../../nutrition/src/DiaryPage.jsx";
import MealScan from "../../nutrition/src/MealAiPage.jsx";
import { App as WorkoutModule } from "../../workout/src/App.jsx";
import foodStyles from "../../nutrition/src/App.css?inline";
import diaryStyles from "../../nutrition/src/DiaryPage.css?inline";
import scanStyles from "../../nutrition/src/MealAiPage.css?inline";
import workoutStyles from "../../workout/src/styles.css?inline";
import { TrainingHome, TrainingSession } from "./training";

const dateParam = (search: URLSearchParams) => {
  const date = search.get("date");
  return date && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) ? date : "";
};

export function Nutrition() {
  const location = useLocation();
  const query = new URLSearchParams(location.search);
  const scan = location.pathname === "/meal-ai" || location.pathname === "/nutrition/scan";
  const food = location.pathname === "/nutrition/foods";
  const style = food ? foodStyles : scan ? scanStyles : diaryStyles;
  // Nutrition dialogs portal to document.body, outside the route's CSS scope.
  const renderedStyle = scan ? `@scope (.nm-nutrition) { ${style} }` : style;
  return <>
    <nav className="nm-subnav" aria-label="Dinh dưỡng"><NavLink end to="/nutrition">Nhật ký ăn uống</NavLink><NavLink to="/nutrition/foods">Thực phẩm</NavLink><NavLink to="/nutrition/scan">Nhận diện món</NavLink></nav>
    <section className="nm-nutrition" key={location.pathname + location.search}>
      <style>{renderedStyle}</style>
      {food ? <FoodCatalog embedded /> : scan ? <MealScan embedded /> : <Diary embedded initialDate={dateParam(query)} openMeal={query.get("add") === "meal"} />}
    </section>
  </>;
}

export function Workout() {
  const { search, hash } = useLocation();
  const query = new URLSearchParams(search);
  const session = query.get("session");
  const history = query.get("view") === "history" || Boolean(hash) || Boolean(dateParam(query));
  const library = query.get("view") === "library";
  return <>
    <nav className="nm-subnav workout-navigation" aria-label="Vận động">
      <Link to="/workout" aria-current={!history && !library ? "page" : undefined}>Buổi hôm nay</Link>
      <Link to="/workout?view=library" aria-current={library ? "page" : undefined}>Thư viện</Link>
      <Link to="/workout?view=history" aria-current={history ? "page" : undefined}>Nhật ký</Link>
      <Link to="/workout#/health">Health Connect</Link>
      <Link to="/workout-v2">Thư viện v2</Link>
    </nav>
    {session ? <TrainingSession key={session} id={session} /> : history ?
      <div className="nm-workout" key={search}>
        <style>{`@scope (.nm-workout) { ${workoutStyles.replace(":root", ":scope")} }`}</style>
        <WorkoutModule sharedSession historyDate={dateParam(query)} />
      </div> : <TrainingHome key={library ? "library" : "home"} library={library} />}
  </>;
}
