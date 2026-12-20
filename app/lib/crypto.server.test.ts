import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decrypt, encrypt, parseKey } from "./crypto.server";

const key = randomBytes(32);

describe("token encryption", () => {
  it("round-trips", () => {
    const token = "hevy-access-token-éxample";
    expect(decrypt(encrypt(token, key), key)).toBe(token);
  });

  it("uses a fresh IV each time", () => {
    expect(encrypt("same", key)).not.toBe(encrypt("same", key));
  });

  it("rejects tampered ciphertext", () => {
    const parts = encrypt("secret", key).split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => decrypt(parts.join("."), key)).toThrow();
  });

  it("rejects the wrong key", () => {
    expect(() => decrypt(encrypt("secret", key), randomBytes(32))).toThrow();
  });

  it("rejects unknown formats", () => {
    expect(() => decrypt("v0.a.b.c", key)).toThrow(/format/);
    expect(() => decrypt("garbage", key)).toThrow(/format/);
  });

  it("validates key length", () => {
    expect(parseKey(randomBytes(32).toString("base64"))).toHaveLength(32);
    expect(() => parseKey(randomBytes(16).toString("base64"))).toThrow(
      /32 bytes/,
    );
  });
});
