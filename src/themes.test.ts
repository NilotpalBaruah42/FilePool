import { describe, expect, it } from "vitest";
import {
  BUILTIN_THEMES,
  DEFAULT_DARK,
  DEFAULT_LIGHT,
  PALETTE_FIELDS,
  allThemes,
  findTheme,
  normalizeHex,
  paletteCssVars,
  paletteFor,
  sanitizeTheme,
  themeFromText,
  uniqueThemeId,
} from "./themes";
import type { Settings, Theme } from "./api/types";

describe("built-in themes", () => {
  it("has exactly 20 themes with unique ids", () => {
    expect(BUILTIN_THEMES).toHaveLength(20);
    const ids = BUILTIN_THEMES.map((t) => t.id);
    expect(new Set(ids).size).toBe(20);
    expect(ids).toEqual([
      "midnight",
      "paper",
      "amoled",
      "graphite",
      "obsidian",
      "arctic",
      "nord",
      "dracula",
      "catppuccin",
      "tokyo-night",
      "solarized",
      "gruvbox",
      "monokai",
      "rose-pine",
      "craft",
      "ocean",
      "forest",
      "sunset",
      "lavender",
      "mint",
    ]);
  });

  it("gives every theme a complete dark and light palette with valid hex colors", () => {
    const hex = /^#[0-9a-f]{6}$/;
    for (const theme of BUILTIN_THEMES) {
      for (const variant of ["dark", "light"] as const) {
        const palette = paletteFor(theme, variant);
        for (const field of PALETTE_FIELDS) {
          expect(palette[field.key], `${theme.id}.${variant}.${field.key}`).toMatch(hex);
        }
      }
    }
  });

  it("maps palette fields to CSS variables", () => {
    const vars = paletteCssVars(BUILTIN_THEMES[0].dark);
    expect(vars["--bg"]).toBe(BUILTIN_THEMES[0].dark.bg);
    expect(vars["--text-secondary"]).toBe(BUILTIN_THEMES[0].dark.text_secondary);
    expect(vars["--accent-text"]).toBe(BUILTIN_THEMES[0].dark.accent_text);
    expect(Object.keys(vars)).toHaveLength(PALETTE_FIELDS.length);
  });
});

describe("theme helpers", () => {
  it("normalizes hex values", () => {
    expect(normalizeHex("#ABC")).toBe("#aabbcc");
    expect(normalizeHex("123456")).toBe("#123456");
    expect(normalizeHex("red")).toBeNull();
    expect(normalizeHex("#12345")).toBeNull();
  });

  it("sanitizes invalid colors and ids", () => {
    const raw: Theme = {
      id: "Ocean Blue!",
      name: "  Ocean  ",
      dark: { ...DEFAULT_DARK, accent: "not-a-color", bg: "#ABC" },
      light: { ...DEFAULT_LIGHT, text: 42 as unknown as string },
    };
    const t = sanitizeTheme(raw)!;
    expect(t.id).toBe("oceanblue");
    expect(t.name).toBe("Ocean");
    expect(t.dark.accent).toBe(DEFAULT_DARK.accent);
    expect(t.dark.bg).toBe("#aabbcc");
    expect(t.light.text).toBe(DEFAULT_LIGHT.text);
  });

  it("rejects empty theme ids", () => {
    expect(sanitizeTheme({ id: "!!!", name: "x", dark: DEFAULT_DARK, light: DEFAULT_LIGHT })).toBeNull();
  });

  it("creates unique ids", () => {
    expect(uniqueThemeId("custom", ["midnight"])).toBe("custom");
    expect(uniqueThemeId("midnight", ["midnight"])).toBe("midnight-2");
    expect(uniqueThemeId("midnight", ["midnight", "midnight-2"])).toBe("midnight-3");
    expect(uniqueThemeId("My Theme!", ["midnight"])).toBe("mytheme");
  });

  it("imports a theme from JSON text", () => {
    const theme = themeFromText(
      JSON.stringify({ id: "ocean", name: "Ocean", dark: { bg: "#001122" }, light: {} }),
      ["midnight"],
    )!;
    expect(theme.id).toBe("ocean");
    expect(theme.dark.bg).toBe("#001122");
    expect(theme.dark.text).toBe(DEFAULT_DARK.text);
    expect(themeFromText("not json", [])).toBeNull();
    expect(themeFromText("[]", [])).toBeNull();
  });

  it("falls back to midnight for unknown theme ids", () => {
    const settings = {
      appearance: { theme_id: "missing" },
      custom_themes: [],
    } as unknown as Pick<Settings, "appearance" | "custom_themes">;
    expect(findTheme(settings).id).toBe("midnight");
    const custom: Theme = { id: "mine", name: "Mine", dark: DEFAULT_DARK, light: DEFAULT_LIGHT };
    expect(allThemes([custom])).toHaveLength(21);
    expect(findTheme({ appearance: { theme_id: "mine" }, custom_themes: [custom] } as unknown as Pick<Settings, "appearance" | "custom_themes">).name).toBe("Mine");
  });
});
