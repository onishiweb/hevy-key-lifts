import { describe, expect, it } from "vitest";
import { profileFromHevy } from "./profile";

describe("profileFromHevy", () => {
  it("takes Hevy's unit for a new account", () => {
    expect(profileFromHevy({ name: "Jane", weight_unit: "lbs" }, null).onCreate).toEqual({ displayName: "Jane", unitPref: "lb" });
    expect(profileFromHevy({ weight_unit: "kg" }, "jane_lifts").onCreate).toEqual({ displayName: "jane_lifts", unitPref: "kg" });
  });

  it("never touches the unit on reconnect, so a choice made in Settings survives", () => {
    const reconnect = profileFromHevy({ name: "Jane", weight_unit: "kg" }, null).onReconnect;
    expect(reconnect).toEqual({ displayName: "Jane" });
    expect("unitPref" in reconnect).toBe(false);
  });

  it("leaves the unit to the database default when Hevy doesn't say", () => {
    expect(profileFromHevy({ username: "jane" }, null).onCreate).toEqual({ displayName: "jane" });
  });
});
