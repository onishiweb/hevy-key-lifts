import { eq } from "drizzle-orm";
import { useEffect } from "react";
import { Form, Link, redirect, useNavigation, useRevalidator } from "react-router";
import { db } from "~/db/client.server";
import { syncState } from "~/db/schema";
import { getUserTimeZone } from "~/lib/lift-data.server";
import { requireUserId } from "~/lib/session.server";
import { isStale } from "~/lib/sync-status";
import { enqueueSync } from "~/sync/trigger.server";
import type { Route } from "./+types/sync";
import styles from "./sync.module.css";

export function meta() {
  return [{ title: "Syncing · Key Lifts" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  const userId = await requireUserId(request);
  const [state] = await db.select().from(syncState).where(eq(syncState.userId, userId));
  if (!state) return { status: "never" as const };

  const stale = isStale(state);

  return {
    status: stale ? ("stalled" as const) : state.status,
    synced: state.syncedWorkouts,
    total: state.totalWorkouts,
    // Formatted here, in the user's zone: the server's locale and clock zone aren't theirs.
    lastSyncedAt: state.lastSyncedAt
      ? new Intl.DateTimeFormat("en-GB", {
          timeZone: await getUserTimeZone(userId),
          day: "numeric",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
        }).format(state.lastSyncedAt)
      : null,
    error: state.error,
    resumable: state.nextPage !== null,
  };
}

export async function action({ request }: Route.ActionArgs) {
  const userId = await requireUserId(request);
  const full = (await request.formData()).get("mode") === "full";
  await enqueueSync(userId, new URL(request.url).origin, full ? "full" : "auto");
  return redirect("/sync");
}

const POLL_MS = 1500;

export default function Sync({ loaderData }: Route.ComponentProps) {
  const revalidator = useRevalidator();
  const navigation = useNavigation();
  const active = loaderData.status === "queued" || loaderData.status === "running";

  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => {
      if (revalidator.state === "idle" && document.visibilityState === "visible") {
        revalidator.revalidate();
      }
    }, POLL_MS);
    return () => clearInterval(id);
  }, [active, revalidator]);

  const synced = ("synced" in loaderData && loaderData.synced) || 0;
  const total = ("total" in loaderData && loaderData.total) || null;
  const pct = total ? Math.min(100, Math.round((synced / total) * 100)) : 0;
  const submitting = navigation.state !== "idle";

  return (
    <main className={styles.main}>
      <h1>Sync with Hevy</h1>

      {active && (
        <section aria-live="polite">
          <p>
            {loaderData.status === "queued"
              ? "Starting…"
              : !loaderData.resumable || total === null
                ? "Checking Hevy for new or changed workouts…"
                : `Syncing workouts: ${synced} of ${total}`}
          </p>
          <div
            className={styles.track}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            aria-label="Sync progress"
          >
            <div className={styles.bar} style={{ width: `${pct}%` }} />
          </div>
          <p className={styles.muted}>
            You can leave this page. The sync keeps running and you can come back.
          </p>
        </section>
      )}

      {loaderData.status === "idle" && (
        <section>
          <p>
            Synced {total ?? synced} {(total ?? synced) === 1 ? "workout" : "workouts"}
            {loaderData.lastSyncedAt && ` · last checked ${loaderData.lastSyncedAt}`}
            .
          </p>
          <p>
            <Link to="/dashboard">Continue to dashboard</Link>
          </p>
          <p className={styles.muted}>
            New workouts come in automatically. Re-import everything if something looks out of step with Hevy.
          </p>
          <SyncButton label="Sync everything again" full disabled={submitting} />
        </section>
      )}

      {loaderData.status === "never" && (
        <section>
          <p>Import your Hevy history to get started.</p>
          <SyncButton label="Start sync" disabled={submitting} />
        </section>
      )}

      {loaderData.status === "error" &&
        (loaderData.error === "reauth" ? (
          <section>
            <p>Your Hevy connection expired.</p>
            <Form method="post" action="/auth/hevy" reloadDocument>
              <button type="submit" className={styles.button}>
                Reconnect Hevy
              </button>
            </Form>
          </section>
        ) : (
          <section>
            <p role="alert">{loaderData.error ?? "The sync stopped."}</p>
            <SyncButton
              label={loaderData.resumable ? "Resume sync" : "Try again"}
              disabled={submitting}
            />
          </section>
        ))}

      {loaderData.status === "stalled" && (
        <section>
          <p role="alert">
            The sync stopped responding at {synced}
            {total ? ` of ${total}` : ""} workouts.
          </p>
          <SyncButton label="Resume sync" disabled={submitting} />
        </section>
      )}
    </main>
  );
}

function SyncButton({ label, disabled, full = false }: { label: string; disabled: boolean; full?: boolean }) {
  return (
    <Form method="post">
      {full && <input type="hidden" name="mode" value="full" />}
      <button type="submit" className={styles.button} disabled={disabled}>
        {label}
      </button>
    </Form>
  );
}
