import { describe, expect, it } from "vitest";
import { dayIn, setDay } from "~/domain/history";
import { isValidTimeZone, userTimeZone } from "./time-zone";

describe("time zones", () => {
  it("validates IANA names", () => {
    expect(isValidTimeZone("Europe/London")).toBe(true);
    expect(isValidTimeZone("America/New_York")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
    expect(isValidTimeZone(42)).toBe(false);
  });

  it("falls back to UTC for missing or bad stored zones", () => {
    expect(userTimeZone({ timeZone: null })).toBe("UTC");
    expect(userTimeZone({ timeZone: "nonsense" })).toBe("UTC");
    expect(userTimeZone({ timeZone: "Asia/Tokyo" })).toBe("Asia/Tokyo");
  });

  it("counts an 8 pm New York session on its local day, not the next UTC day", () => {
    const eightPmNewYork = new Date("2026-12-19T01:00:00Z"); // 18 Dec, 20:00 EST
    expect(dayIn(eightPmNewYork, "America/New_York")).toBe("2026-12-18");
    expect(dayIn(eightPmNewYork, "UTC")).toBe("2026-12-19");
  });

  it("handles zones ahead of UTC and summer time", () => {
    expect(dayIn(new Date("2026-12-18T20:00:00Z"), "Asia/Tokyo")).toBe("2026-12-19");
    expect(dayIn(new Date("2026-07-01T23:30:00Z"), "Europe/London")).toBe("2026-07-02"); // BST
  });

  it("uses a precomputed day when a set has one", () => {
    const performedAt = new Date("2026-12-19T01:00:00Z");
    expect(setDay({ performedAt })).toBe("2026-12-19");
    expect(setDay({ performedAt, day: "2026-12-18" })).toBe("2026-12-18");
  });
});
