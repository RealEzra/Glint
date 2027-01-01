import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import "@/lib/dev/fakeAndroid";
// Before the rest of Glint, so it notes when that can't load
import { problemLog } from "@/lib/problemLog";
import App from "./App";
import { isAndroidRuntime } from "@/lib/runtime";
import { initSafeArea } from "@/lib/safeArea";
import { usePlayerStore } from "@/store/playerStore";

problemLog.names = () => {
  const { track, queue, currentLyric, nextLyric } = usePlayerStore.getState();
  return [currentLyric, nextLyric, ...[track, ...queue].flatMap((t) => (t ? [t.title, t.artist, t.album ?? ""] : []))];
};
initSafeArea();
// For the styles that spare the battery
document.documentElement.toggleAttribute("data-android", isAndroidRuntime());

// index.html colored the page until the styles were there
document.documentElement.style.background = "";

// A device that's already paired doesn't need the code it scanned
if (window.location.hash.startsWith("#pair=")) window.history.replaceState(null, "", window.location.pathname + window.location.search);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
