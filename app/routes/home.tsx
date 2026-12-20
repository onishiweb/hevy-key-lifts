import { eq } from "drizzle-orm";
import { data, Form } from "react-router";
import { db } from "~/db/client.server";
import { users } from "~/db/schema";
import { hevyGet } from "~/hevy/client.server";
import { HevyReauthRequired } from "~/hevy/tokens.server";
import { destroySession, getSession } from "~/lib/session.server";
import type { Route } from "./+types/home";
import styles from "./home.module.css";

export function meta({}: Route.MetaArgs) {
  return [
    { title: "Key Lifts" },
    {
      name: "description",
      content:
        "Squat, bench and deadlift progress from your Hevy workouts: e1RM, totals and GL points.",
    },
  ];
}

export async function loader({ request }: Route.LoaderArgs) {
  const session = await getSession(request);
  const userId = session.get("userId");
  if (!userId) return { state: "anonymous" as const };

  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user) {
    // Session points at a deleted user: sign out.
    return data(
      { state: "anonymous" as const },
      { headers: { "Set-Cookie": await destroySession(session) } },
    );
  }

  // Temporary live check that the stored token works (until /sync exists).
  try {
    const { workout_count } = await hevyGet<{ workout_count: number }>(
      userId,
      "/v1/workouts/count",
    );
    return {
      state: "connected" as const,
      name: user.displayName,
      unit: user.unitPref,
      workoutCount: workout_count,
    };
  } catch (error) {
    if (error instanceof HevyReauthRequired) {
      return { state: "reauth" as const, name: user.displayName };
    }
    console.error(`Hevy check failed: ${String(error)}`);
    return {
      state: "connected" as const,
      name: user.displayName,
      unit: user.unitPref,
      workoutCount: null,
    };
  }
}

function ConnectButton({ label = "Connect Hevy" }: { label?: string }) {
  return (
    <Form method="post" action="/auth/hevy" reloadDocument>
      <button type="submit" className={styles.button}>
        {label}
      </button>
    </Form>
  );
}

export default function Home({ loaderData }: Route.ComponentProps) {
  return (
    <main className={styles.main}>
      <h1 className={styles.title}>Key Lifts</h1>
      <p className={styles.lede}>
        Your squat, bench and deadlift from Hevy, as estimated maxes, totals
        and GL points over time.
      </p>

      {loaderData.state === "anonymous" && <ConnectButton />}

      {loaderData.state === "reauth" && (
        <>
          <p>Your Hevy connection has expired.</p>
          <ConnectButton label="Reconnect Hevy" />
        </>
      )}

      {loaderData.state === "connected" && (
        <section className={styles.card}>
          <p>
            Connected as <strong>{loaderData.name ?? "your Hevy account"}</strong>
            {" · "}units: {loaderData.unit}
          </p>
          <p className={styles.muted}>
            {loaderData.workoutCount === null
              ? "Couldn't reach Hevy just now."
              : `${loaderData.workoutCount} workouts in Hevy.`}
          </p>
          <Form method="post" action="/auth/disconnect">
            <button type="submit" className={styles.secondary}>
              Disconnect and delete my data
            </button>
          </Form>
        </section>
      )}
    </main>
  );
}
