import { createRoot } from "react-dom/client";
import { AddProperty } from "./AddProperty";
import { App } from "./App";
import { Compare } from "./Compare";
import { HowItWorks } from "./HowItWorks";
import { Import } from "./Import";
import "./index.css";
import { Pipeline } from "./Pipeline";
import { Planner } from "./planner/Planner";
import { Report } from "./Report";

const params = new URLSearchParams(window.location.search);
const view = params.get("view");

createRoot(document.getElementById("root")!).render(
  view === "pipeline" ? <Pipeline />
    : view === "report" ? <Report id={Number(params.get("id"))} />
    : view === "compare" ? <Compare initial={params.get("ids")} />
    : view === "import" ? <Import />
    : view === "add" ? <AddProperty />
    : view === "planner" ? <Planner />
    : view === "help" ? <HowItWorks />
    : <App />,
);
