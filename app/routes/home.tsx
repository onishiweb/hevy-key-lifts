import { eq } from "drizzle-orm";
import { data, Form, redirect } from "react-router";
import { db } from "~/db/client.server";
import { syncState, users } from "~/db/schema";
import { Logo } from "~/components/Logo";
import { ThemeToggle } from "~/components/ThemeToggle";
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
  if (!userId) return null;

  const [user] = await db.select({ onboardedAt: users.onboardedAt }).from(users).where(eq(users.id, userId));
  if (!user) {
    // Session points at a deleted user: sign out and show the landing page.
    return data(null, { headers: { "Set-Cookie": await destroySession(session) } });
  }
  if (!user.onboardedAt) throw redirect("/onboarding");
  const [sync] = await db
    .select({ lastSyncedAt: syncState.lastSyncedAt })
    .from(syncState)
    .where(eq(syncState.userId, userId));
  throw redirect(sync?.lastSyncedAt ? "/dashboard" : "/sync");
}

export default function Home() {
  return (
    <main className={styles.main}>
      <div className={styles.topbar}>
        <ThemeToggle />
      </div>
      <h1 className={styles.title}>
        <Logo height={56} className={styles.logo} />
        Key Lifts
      </h1>
      <p className={styles.lede}>
        Your squat, bench and deadlift from Hevy, as estimated maxes, totals
        and GL points over time.
      </p>
      <Form method="post" action="/auth/hevy" reloadDocument>
        <button type="submit" className={styles.button}>
          Connect Hevy
        </button>
      </Form>
    </main>
  );
}
