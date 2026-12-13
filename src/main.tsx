import { createRoot } from "react-dom/client";
import { lazy, Suspense } from "react";
import Landing from "./views/Landing";
import "./style.css";
import "./operations.css";
import "./overview.css";
import "./landing.css";

const App = lazy(() => import("./App"));
const root = createRoot(document.getElementById("root")!);
function renderRoute() {
  const home = !location.hash || location.hash === "#home";
  document.title = home
    ? "Aquifer | Groundwater survey and field planning"
    : "Aquifer | Field workspace";
  root.render(
    home ? (
      <Landing />
    ) : (
      <Suspense
        fallback={
          <p role="status" className="wrap">
            Loading survey data…
          </p>
        }
      >
        <App />
      </Suspense>
    ),
  );
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", renderRoute);
renderRoute();
