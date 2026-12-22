import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./index.css";
import { Pipeline } from "./Pipeline";
import { Report } from "./Report";

const params = new URLSearchParams(window.location.search);
const view = params.get("view");

createRoot(document.getElementById("root")!).render(
  view === "pipeline" ? <Pipeline /> : view === "report" ? <Report id={Number(params.get("id"))} /> : <App />,
);
