import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import App from "./App";
import { initSafeArea } from "@/lib/safeArea";

initSafeArea();

// A device that's already paired doesn't need the code it scanned
if (window.location.hash.startsWith("#pair=")) window.history.replaceState(null, "", window.location.pathname + window.location.search);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
