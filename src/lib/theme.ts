/** Theme management for dashboard appearance.
 *  Manages the --primary-color CSS variable and data-theme attribute on <html>.
 *  Persists theme_color and theme_mode to localStorage for fast initial load.
 *  Supports auto-computed contrast text colors.
 */

import { useEffect, useState } from "react";

type ThemeMode = "light" | "dark" | "system";

interface UseThemeResult {
  theme: ThemeMode;
  themeColor: string;
  setTheme: (mode: ThemeMode, color?: string) => void;
  setThemeColor: (color: string) => void;
  setThemeMode: (mode: ThemeMode) => void;
}

/** 16 preset accent colors with readable contrast */
export const PRESET_COLORS = [
  "#16324f", /* Navy */
  "#0891b2", /* Ocean Blue */
  "#67e8f9", /* Sky */
  "#10b981", /* Teal */
  "#84cc16", /* Lime */
  "#22c55e", /* Emerald */
  "#16a34a", /* Forest Green */
  "#84cc16", /* Lime */
  "#facc15", /* Yellow/Amber */
  "#f97316", /* Orange */
  "#ef4444", /* Red */
  "#f472b6", /* Rose/Pink */
  "#ec4899", /* Pink */
  "#a855f7", /* Purple */
  "#c084fc", /* Violet */
  "#64748b", /* Slate/Gray */
] as const;

export type PresetColor = (typeof PRESET_COLORS)[number];

/** 6 theme presets: full combos of accent color + mode */
export const THEME_PRESETS = [
  { name: "Ocean", color: "#0891b2", mode: "light" },
  { name: "Forest", color: "#22c55e", mode: "light" },
  { name: "Sunset", color: "#f97316", mode: "light" },
  { name: "Midnight", color: "#0d9488", mode: "dark" },
  { name: "Lavender", color: "#a855f7", mode: "light" },
  { name: "Classic Navy", color: "#16324f", mode: "light" },
] as const;

/** Load saved theme from localStorage or system preference */
const loadSavedTheme = (): { mode: ThemeMode; color: string } => {
  try {
    const lsMode = localStorage.getItem("sgov-theme") as string | null;
    const lsColor = localStorage.getItem("sgov-primary-color") as string | null;

    let mode: ThemeMode = "light";
    if (lsMode === "dark" || lsMode === "light") {
      mode = lsMode as ThemeMode;
    } else {
      const prefersDark = typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
      mode = prefersDark ? "dark" : "light";
    }

    const color = lsColor ?? "#16324f";
    return { mode, color };
  } catch {
    return { mode: "light", color: "#16324f" };
  }
};

/** Save theme to localStorage */
const saveToLocalStorage = (mode: ThemeMode, color: string) => {
  try {
    localStorage.setItem("sgov-theme", mode);
    localStorage.setItem("sgov-primary-color", color);
  } catch {
    // Ignore localStorage errors
  }
};

/** Apply theme to the document */
const applyThemeToDocument = (mode: ThemeMode, color: string) => {
  const root = document.documentElement;
  root.style.setProperty("--primary-color", color);

  if (mode === "system") {
    root.removeAttribute("data-theme");
  } else {
    root.setAttribute("data-theme", mode);
  }

  if (mode === "light") {
    root.style.setProperty("--bg-color", "#ffffff");
    root.style.setProperty("--card-bg", "#f9fafb");
    root.style.setProperty("--text-color", "#111827");
    root.style.setProperty("--border-color", "#e5e7eb");
  } else if (mode === "dark") {
    root.style.setProperty("--bg-color", "#111827");
    root.style.setProperty("--card-bg", "#1f2937");
    root.style.setProperty("--text-color", "#f9fafb");
    root.style.setProperty("--border-color", "#374151");
  }
};

/** Color contrast helper - returns text color based on background brightness */
const getContrastColor = (hex: string): string => {
  const cleanHex = hex.replace("#", "");
  const expandedHex = cleanHex.length === 3 ? cleanHex.split("").map(c => c + c).join("") : cleanHex;
  const r = parseInt(expandedHex.slice(0, 2), 16);
  const g = parseInt(expandedHex.slice(2, 4), 16);
  const b = parseInt(expandedHex.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.5 ? "#ffffff" : "#111827";
};

export function useTheme(): UseThemeResult {
  // Initialize from localStorage or default
  const storedMode = localStorage.getItem("sgov-theme") as ThemeMode | null;
  const storedColor = localStorage.getItem("sgov-primary-color") as string | null;

  const [theme, setThemeState] = useState<ThemeMode>(storedMode ?? "light");
  const [themeColor, setThemeColorState] = useState<string>(storedColor ?? "#16324f");

  // On mount, apply the saved theme
  useEffect(() => {
    const { mode, color } = loadSavedTheme();
    setThemeState(mode);
    setThemeColorState(color);
    applyThemeToDocument(mode, color);
    saveToLocalStorage(mode, color);
  }, []);

  // Apply theme on mount/change, and set up system preference listener
  useEffect(() => {
    const color = themeColor;

    document.documentElement.style.setProperty("--primary-color", color);

    if (theme === "system") {
      document.documentElement.removeAttribute("data-theme");
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      const handler = (e: MediaQueryListEvent) => {
        setThemeState(e.matches ? "dark" : "light");
        const newColor = e.matches ? "#1f2937" : "#16324f";
        document.documentElement.style.setProperty("--primary-color", newColor);
        setThemeColorState(newColor);
      };
      mq.addListener(handler);
      return () => mq.removeListener(handler);
    } else {
      document.documentElement.setAttribute("data-theme", theme);
    }
  }, [theme, themeColor]);

  const setTheme = (mode: ThemeMode, color?: string) => {
    const realColor = color ?? themeColor;
    setThemeState(mode);
    setThemeColorState(realColor);
    applyThemeToDocument(mode, realColor);
    saveToLocalStorage(mode, realColor);
  };

  const setThemeColor = (color: string) => {
    setThemeColorState(color);
    document.documentElement.style.setProperty("--primary-color", color);
    const contrast = getContrastColor(color);
    document.documentElement.style.setProperty("--text-color", contrast);
    saveToLocalStorage(theme, color);
  };

  const setThemeMode = (mode: ThemeMode) => {
    setThemeState(mode);
    if (mode === "system") {
      document.documentElement.removeAttribute("data-theme");
    } else {
      document.documentElement.setAttribute("data-theme", mode);
    }
    saveToLocalStorage(mode, themeColor);
  };

  return { theme, themeColor, setTheme, setThemeColor, setThemeMode };
}