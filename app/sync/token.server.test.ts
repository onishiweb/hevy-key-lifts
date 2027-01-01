import { beforeAll, describe, expect, it } from "vitest";

beforeAll(() => {
  process.env.SESSION_SECRET = "test-secret";
});

describe("sync tokens", async () => {
  const { createSyncToken, verifySyncToken } = await import("./token.server");

  it("round-trips", () => {
    expect(verifySyncToken(createSyncToken("user-1"))).toEqual({ userId: "user-1", mode: "auto" });
    expect(verifySyncToken(createSyncToken("user-1", Date.now(), "full"))).toEqual({ userId: "user-1", mode: "full" });
  });

  it("rejects expired tokens", () => {
    const token = createSyncToken("user-1", 0);
    expect(verifySyncToken(token, token.expires + 1)).toBeNull();
  });

  it("rejects a token re-pointed at another user", () => {
    expect(verifySyncToken({ ...createSyncToken("user-1"), userId: "user-2" })).toBeNull();
  });

  it("rejects a token switched to another mode", () => {
    expect(verifySyncToken({ ...createSyncToken("user-1"), mode: "full" })).toBeNull();
  });

  it("rejects malformed bodies", () => {
    expect(verifySyncToken(null)).toBeNull();
    expect(verifySyncToken({ userId: "u", expires: "soon", sig: "x" })).toBeNull();
    expect(verifySyncToken({ ...createSyncToken("u"), sig: "short" })).toBeNull();
  });
});
