import { useEffect } from "react";

/** Restores the saved theme. Call once from the page so it does not depend on the toggle being on screen. */
export function useSavedTheme() {
  useEffect(() => {
    try { if (localStorage.getItem("rv_theme") === "light") document.documentElement.classList.add("light"); } catch { /* ignore */ }
  }, []);
}
