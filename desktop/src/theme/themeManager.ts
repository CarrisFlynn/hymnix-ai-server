export type ThemeMode = "light" | "dark";
export type AppearanceMode = ThemeMode | "auto";
/** `swatch` mirrors `--accent` from the theme file so the first-run swatch row can
 *  preview each preset before it is applied. `tests/components.test.mjs` compares
 *  the two, so the copy cannot drift. */
export type ThemeDefinition = {
  id: string; mode: ThemeMode; label: string;
  /** Mirrors --accent, --bg and --surface of the theme file so a settings card can
   *  preview a preset without applying it. tests/components.test.mjs keeps them equal. */
  swatch: string; bg: string; surface: string;
};
export type AppearancePreferences = { mode: AppearanceMode; lightTheme: string; darkTheme: string };

export const THEMES: ThemeDefinition[] = [
  { id: "camellia-white", mode: "light", label: "Camellia white", swatch: "#E72D48", bg: "#FAF7F2", surface: "#FFFDFA" },
  { id: "deep-sea-blue", mode: "light", label: "Deep sea blue", swatch: "#122E8A", bg: "#F3F5F9", surface: "#FFFFFF" },
  { id: "ink-green", mode: "light", label: "Ink green", swatch: "#236050", bg: "#F4F7F6", surface: "#FFFFFF" },
  { id: "honey-crimson", mode: "light", label: "Honey crimson", swatch: "#9B0A11", bg: "#FAF3F3", surface: "#FFFFFF" },
  { id: "aurora-cyan", mode: "dark", label: "Aurora cyan", swatch: "#00DFEA", bg: "#000000", surface: "#111C1E" },
  { id: "orange-dark", mode: "dark", label: "Orange dark", swatch: "#FF812C", bg: "#110E0B", surface: "#201B18" },
  { id: "rog-red-black", mode: "dark", label: "ROG red black", swatch: "#C10000", bg: "#0F0A0A", surface: "#1E1616" },
  { id: "neon-black", mode: "dark", label: "Neon black", swatch: "#00FE92", bg: "#0A110E", surface: "#16201C" },
  { id: "graphite-gold", mode: "dark", label: "Graphite gold", swatch: "#D4AF37", bg: "#100F0B", surface: "#1F1D18" },
];

export const THEME_IDS = THEMES.map((theme) => theme.id);
export const DEFAULT_THEME = "camellia-white";
export const DEFAULT_DARK_THEME = "aurora-cyan";
/** The dark theme used to be called cyan-dark; a stored value must still open. */
const THEME_ALIASES: Record<string, string> = { "cyan-dark": "aurora-cyan", "emerald-silver": "aurora-cyan" };
const APPEARANCE_KEY = "hymnix.appearance.v2";

export function modeOf(id: string): ThemeMode {
  return THEMES.find((theme) => theme.id === migrateThemeId(id))?.mode ?? "light";
}

export function systemMode(): ThemeMode {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function readAppearance(): AppearancePreferences {
  try {
    const raw = localStorage.getItem(APPEARANCE_KEY);
    if (raw) {
      const value = JSON.parse(raw) as Partial<AppearancePreferences>;
      const mode = value.mode === "light" || value.mode === "dark" || value.mode === "auto" ? value.mode : "auto";
      const lightTheme = THEMES.some((item) => item.id === value.lightTheme && item.mode === "light") ? value.lightTheme! : DEFAULT_THEME;
      const darkTheme = THEMES.some((item) => item.id === value.darkTheme && item.mode === "dark") ? value.darkTheme! : DEFAULT_DARK_THEME;
      return { mode, lightTheme, darkTheme };
    }
    const legacy = localStorage.getItem("hymnix.theme") || "";
    const id = THEME_IDS.includes(legacy) ? legacy : DEFAULT_THEME;
    return modeOf(id) === "dark"
      ? { mode: "auto", lightTheme: DEFAULT_THEME, darkTheme: id }
      : { mode: "auto", lightTheme: id, darkTheme: DEFAULT_DARK_THEME };
  } catch {
    return { mode: "auto", lightTheme: DEFAULT_THEME, darkTheme: DEFAULT_DARK_THEME };
  }
}

export function activeMode(preferences = readAppearance()): ThemeMode {
  return preferences.mode === "auto" ? systemMode() : preferences.mode;
}

/** Old ids keep working: a stored "cyan-dark" now means the emerald theme. */
export function migrateThemeId(id: string): string {
  return THEME_ALIASES[id] || id;
}

export function selectedTheme(preferences = readAppearance()): string {
  return migrateThemeId(activeMode(preferences) === "dark" ? preferences.darkTheme : preferences.lightTheme);
}

export function readStoredTheme(): string { return selectedTheme(); }
export function readStoredMode(): AppearanceMode { return readAppearance().mode; }

export function persistAppearanceMode(mode: AppearanceMode): AppearancePreferences {
  const next = { ...readAppearance(), mode };
  try { localStorage.setItem(APPEARANCE_KEY, JSON.stringify(next)); } catch { /* private mode */ }
  return next;
}

/** Save the selection independently for its light or dark mode. */
export function persistTheme(id: string): AppearancePreferences {
  const wanted = migrateThemeId(id);
  const theme = THEMES.find((item) => item.id === wanted);
  if (!theme) return readAppearance();
  const current = readAppearance();
  const next = theme.mode === "dark" ? { ...current, darkTheme: wanted } : { ...current, lightTheme: wanted };
  try {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify(next));
    localStorage.setItem("hymnix.theme", wanted);
  } catch { /* private mode */ }
  return next;
}

/** Applies a preset to the document without touching React state. */
export function applyTheme(id: string, mode = modeOf(id)): void {
  const root = document.documentElement;
  root.dataset.theme = id;
  root.dataset.mode = mode;
  root.style.colorScheme = mode;
}

export function applyStoredAppearance(): void {
  const preferences = readAppearance();
  applyTheme(selectedTheme(preferences), activeMode(preferences));
}
