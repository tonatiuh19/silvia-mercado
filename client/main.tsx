import "./global.css";
import "./i18n";
import { createRoot } from "react-dom/client";
import App from "./App";

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Failed to find the root element");

// The prerendered <head> tags (data-seo) are for crawlers / link previews; the live app manages <head> with
// Helmet from the same registry, so drop the static copies first (no duplicate titles / canonicals).
document.head.querySelectorAll("[data-seo]").forEach((el) => el.remove());
const root = createRoot(rootElement);
// COMING_SOON=true: the edge middleware serves proximamente.html for every URL (marked with this meta).
if (document.querySelector('meta[name="sm-coming-soon"]')) {
  void import("./pages/ComingSoon").then(({ default: ComingSoon }) => root.render(<ComingSoon />));
} else {
  // The prerendered body is replaced by the live app (same markup, now interactive).
  root.render(<App />);
}
