import { createRoot } from "react-dom/client";
import App from "./App";
import ErrorBoundary from "./components/ErrorBoundary";
import { initTitleSync } from "./titleSync";
import "./style.css";
import "./operations.css";
import "./workspace.css";
import "./shell.css";
import "./field.css";
import "./polish.css";

initTitleSync();
createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
