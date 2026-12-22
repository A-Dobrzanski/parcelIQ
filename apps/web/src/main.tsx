import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./index.css";
import { Pipeline } from "./Pipeline";

const view = new URLSearchParams(window.location.search).get("view");

createRoot(document.getElementById("root")!).render(view === "pipeline" ? <Pipeline /> : <App />);
