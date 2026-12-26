import { describe, expect, it } from "vitest";
import { basisCookie, basisFromCookie } from "./basis";

describe("basis", () => {
  it("reads the cookie among others, defaulting to estimated", () => {
    expect(basisFromCookie("theme=dark; basis=actual; __session=x")).toBe("actual");
    expect(basisFromCookie("basis=estimated")).toBe("estimated");
    expect(basisFromCookie("basis=nonsense")).toBe("estimated");
    expect(basisFromCookie("mybasis=actual")).toBe("estimated");
    expect(basisFromCookie(null)).toBe("estimated");
  });

  it("writes a cookie it can read back", () => {
    expect(basisCookie("actual")).toBe("basis=actual; Path=/; Max-Age=31536000; SameSite=Lax");
    expect(basisFromCookie(basisCookie("actual"))).toBe("actual");
  });
});
