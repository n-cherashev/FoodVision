import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { DemoPage } from "./components/DemoPage";
import "./styles.css";

createRoot(document.getElementById("root")!).render(<StrictMode><DemoPage /></StrictMode>);
