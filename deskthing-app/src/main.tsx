import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "../../src/styles/party.css";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
