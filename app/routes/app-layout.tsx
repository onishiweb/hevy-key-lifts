import { eq } from "drizzle-orm";
import { Outlet } from "react-router";
import { AppNav } from "~/components/AppNav";
import { TimeZoneDetector } from "~/components/TimeZone";
import { db } from "~/db/client.server";
import { syncState, users } from "~/db/schema";
import { requireUserId } from "~/lib/session.server";
import { syncStatusFrom } from "~/lib/sync-status";
import { SyncWatcher } from "~/components/SyncWatcher";
import { isSyncDue } from "~/sync/mapping";
import { syncOnVisit } from "~/sync/trigger.server";
import type { Route } from "./+types/app-layout";

// Layout for signed-in pages: the app bar plus the page. Its loader re-runs on
// navigation (and while /sync polls), so the status stays current.
export async function loader({ request }: Route.LoaderArgs) {
  const userId = await requireUserId(request);
  const [[state], [user]] = await Promise.all([
    db.select().from(syncState).where(eq(syncState.userId, userId)),
    db.select({ timeZone: users.timeZone }).from(users).where(eq(users.id, userId)),
  ]);
  // Opening the app picks up workouts logged since the last sync.
  if (state && isSyncDue(state) && (await syncOnVisit(userId, new URL(request.url).origin))) {
    return { status: { kind: "syncing" as const, synced: 0, total: null }, needsTimeZone: !user?.timeZone };
  }
  return { status: syncStatusFrom(state ?? null), needsTimeZone: !user?.timeZone };
}

export default function AppLayout({ loaderData }: Route.ComponentProps) {
  return (
    <>
      <AppNav status={loaderData.status} />
      <TimeZoneDetector needed={loaderData.needsTimeZone} />
      <SyncWatcher syncing={loaderData.status.kind === "syncing"} />
      <Outlet />
    </>
  );
}
