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
import { WorkoutPlanning } from "./workout-planning";
import { WorkoutExecution, WorkoutJournal, WorkoutProgress } from "./workout-execution";
import { StravaPanel } from "./strava-panel";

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
  const guided = query.get("view") === "guided";
  const run = query.get("view") === "run";
  const progress = query.get("view") === "progress";
  const journal = query.get("view") === "journal";
  const strava = query.get("view") === "strava";
  return <>
    <nav className="nm-subnav workout-navigation" aria-label="Vận động">
      <Link to="/workout" aria-current={!history && !library && !guided && !session && !run && !progress && !journal && !strava ? "page" : undefined}>Lịch tập</Link>
      <Link to="/workout?view=run" aria-current={run ? "page" : undefined}>Buổi tập</Link>
      <Link to="/workout?view=journal" aria-current={journal ? "page" : undefined}>Nhật ký</Link>
      <Link to="/workout?view=progress" aria-current={progress ? "page" : undefined}>Tiến bộ</Link>
      <Link to="/workout/library">Thư viện bài tập</Link>
      <Link to="/workout?view=strava" aria-current={strava ? "page" : undefined}>Strava</Link>
    </nav>
    {strava ? <StravaPanel /> : run ? <WorkoutExecution key={search} /> : journal ? <WorkoutJournal entry={query.get("entry")} /> : progress ? <WorkoutProgress /> :
     session ? <TrainingSession key={session} id={session} /> : history ?
      <div className="nm-workout" key={search}>
        <style>{`@scope (.nm-workout) { ${workoutStyles.replace(":root", ":scope")} }`}</style>
        <WorkoutModule sharedSession historyDate={dateParam(query)} />
      </div> : library || guided ? <TrainingHome key={library ? "library" : "home"} library={library} /> : <WorkoutPlanning />}
  </>;
}
