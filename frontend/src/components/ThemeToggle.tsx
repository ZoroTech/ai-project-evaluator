import { useEffect, useState } from "react";

export type Theme = "light" | "dark";

/** Dark is the default: the original black theme is the one people liked. */
export function getTheme(): Theme {
  try {
    return localStorage.getItem("ape_theme") === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

export function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle("dark", theme === "dark");
  try {
    localStorage.setItem("ape_theme", theme);
  } catch {
    /* private mode: theme just won't persist */
  }
}

/** Light/dark switch. Render it in every top-level layout (Shell, Landing,
 * Login, Gallery, Forgot/Reset) so it is reachable from any screen. */
export default function ThemeToggle({ className = "" }: { className?: string }) {
  const [theme, setTheme] = useState<Theme>(() => getTheme());
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const next = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      onClick={() => setTheme(next)}
      title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      className={`rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100 ${className}`}
    >
      {theme === "dark" ? "☀ Light" : "☾ Dark"}
    </button>
  );
}
