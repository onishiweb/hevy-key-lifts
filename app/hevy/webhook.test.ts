import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseWebhook, verifyHevySignature } from "./webhook";

const secret = "client-secret";
const body = JSON.stringify({ type: "workout.created", workoutId: "w1", userId: "u1" });
const sign = (b: string, s = secret) => `sha256=${createHmac("sha256", s).update(b).digest("hex")}`;

describe("verifyHevySignature", () => {
  it("accepts Hevy's signature over the raw body", () => {
    expect(verifyHevySignature(body, sign(body), secret)).toBe(true);
  });

  it("rejects a missing, malformed or wrong signature", () => {
    expect(verifyHevySignature(body, null, secret)).toBe(false);
    expect(verifyHevySignature(body, "sha256=abc", secret)).toBe(false);
    expect(verifyHevySignature(body, sign(body, "other-secret"), secret)).toBe(false);
  });

  it("rejects a body changed after signing (even just whitespace)", () => {
    expect(verifyHevySignature(body + " ", sign(body), secret)).toBe(false);
  });
});

describe("parseWebhook", () => {
  it("reads a workout.created event", () => {
    expect(parseWebhook(body)).toEqual({ type: "workout.created", workoutId: "w1", userId: "u1" });
  });

  it("ignores other events and junk", () => {
    expect(parseWebhook(JSON.stringify({ type: "workout.deleted", userId: "u1" }))).toBeNull();
    expect(parseWebhook(JSON.stringify({ type: "workout.created" }))).toBeNull();
    expect(parseWebhook("not json")).toBeNull();
  });
});
