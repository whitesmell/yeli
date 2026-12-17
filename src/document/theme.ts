import type { JsonObject, JsonValue } from "./model.ts";

export const themePattern = "^[a-z][a-z0-9-]{0,31}$";
const identifier = new RegExp(themePattern, "u");
export function isThemeId(value: unknown): value is string {
  return typeof value === "string" && identifier.test(value);
}

// v1 allowed arbitrary safe JSON before this key acquired a meaning.
export type StoredTheme = string | null | { legacy: JsonValue };
export function storedTheme(settings: JsonObject): StoredTheme {
  if (settings.theme === undefined) return null;
  return isThemeId(settings.theme)
    ? settings.theme
    : { legacy: settings.theme };
}
export function sameTheme(a: StoredTheme, b: StoredTheme) {
  return (
    a === b ||
    (typeof a === "object" &&
      typeof b === "object" &&
      JSON.stringify(a) === JSON.stringify(b))
  );
}

export function displayTheme(value: unknown) {
  return value === "report" || value === "manuscript" ? value : "yeli";
}

export function withTheme(
  settings: JsonObject,
  theme: StoredTheme,
): JsonObject {
  const next = { ...settings };
  if (theme === null) delete next.theme;
  else next.theme = typeof theme === "string" ? theme : theme.legacy;
  return next;
}
