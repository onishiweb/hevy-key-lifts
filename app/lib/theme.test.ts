import { describe, expect, it } from "vitest";
import { effectiveTheme, isTheme, themeCookie, themeFromCookie } from "./theme";

describe("theme", () => {
  it("reads the theme cookie among others, defaulting to system", () => {
    expect(themeFromCookie("a=1; theme=dark; __session=x")).toBe("dark");
    expect(themeFromCookie("theme=light")).toBe("light");
    expect(themeFromCookie("theme=purple")).toBe("system");
    expect(themeFromCookie("mytheme=dark")).toBe("system");
    expect(themeFromCookie(null)).toBe("system");
  });

  it("writes a year-long, site-wide cookie", () => {
    expect(themeCookie("dark")).toBe("theme=dark; Path=/; Max-Age=31536000; SameSite=Lax");
  });

  it("resolves the effective theme", () => {
    expect(effectiveTheme("system", true)).toBe("dark");
    expect(effectiveTheme("system", false)).toBe("light");
    expect(effectiveTheme("light", true)).toBe("light");
    expect(effectiveTheme("dark", false)).toBe("dark");
    expect(isTheme("system")).toBe(true);
    expect(isTheme(1)).toBe(false);
  });
});
