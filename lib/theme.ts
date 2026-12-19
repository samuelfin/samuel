/**
 * Light/dark theme preference.
 *
 * The choice is kept in a cookie so the server can render `<html data-theme>` and
 * the page never flashes the wrong theme. With no cookie the stylesheet follows the
 * reader's system setting (`prefers-color-scheme`). The cookie holds only the word
 * "light" or "dark": anything else is ignored.
 */
export const THEME_COOKIE = "sfi-theme";

export type Theme = "light" | "dark";

export function parseTheme(value: string | undefined | null): Theme | undefined {
  return value === "light" || value === "dark" ? value : undefined;
}

/** One year, the longest a preference cookie needs to last. */
export const THEME_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
