import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { SieveDesk } from "@/components/sieve-desk";
import "./pages.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SieveDesk />
  </StrictMode>,
);
