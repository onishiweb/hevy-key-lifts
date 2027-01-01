import type { HevyUserInfo } from "./client.server";

type Unit = "kg" | "lb";

/**
 * What a Hevy connect writes to the user row. Hevy's unit setting is only the
 * starting point (PLAN: Hevy setting → kg → user override), so it's used when
 * the account is created and never on a reconnect, where it would undo a unit
 * the user chose in Settings. The display name always follows Hevy.
 */
export function profileFromHevy(info: HevyUserInfo, fallbackName: string | null) {
  const displayName = info.name || info.username || fallbackName;
  const unitPref: Unit | undefined = info.weight_unit ? (info.weight_unit === "lbs" ? "lb" : "kg") : undefined;
  return {
    onCreate: { displayName, ...(unitPref && { unitPref }) },
    onReconnect: { displayName },
  };
}
