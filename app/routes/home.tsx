import { eq } from "drizzle-orm";
import { data, Form, redirect } from "react-router";
import { db } from "~/db/client.server";
import { syncState, users } from "~/db/schema";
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
      <h1 className={styles.title}>Key Lifts</h1>
      <p className={styles.lede}>
        Your squat, bench and deadlift from Hevy, as estimated maxes, totals
        and GL points over time.
      </p>
      <ConnectButton />
      <p className={styles.small}>Read-only. Nothing in your Hevy account is changed.</p>

      <section className={styles.section} aria-labelledby="what-heading">
        <h2 id="what-heading">What you get</h2>
        <ul className={styles.list}>
          <li>
            <strong>Current maxes</strong> for each lift, estimated from your heaviest recent sets (using RPE when you
            log it), next to the heaviest single you&apos;ve actually lifted.
          </li>
          <li>
            <strong>Your total and GL or DOTS points</strong> over time, from your bodyweight in Hevy or entered here.
          </li>
          <li>
            <strong>Training blocks</strong> worked out from your history, and how variations like paused or close-grip
            bench compare with the competition lift.
          </li>
        </ul>
        <p className={styles.muted}>
          New workouts appear by themselves a few moments after you save them in Hevy.
        </p>
      </section>

      <section className={styles.section} aria-labelledby="data-heading">
        <h2 id="data-heading">Your data</h2>
        <ul className={styles.list}>
          <li>
            Key Lifts reads your <strong>workouts, exercises, bodyweight and unit setting</strong> from Hevy. It
            can&apos;t create, change or delete anything there.
          </li>
          <li>Your Hevy connection is stored encrypted. Nothing is shared or sold.</li>
          <li>
            <strong>Settings → Disconnect Hevy and delete my data</strong> removes everything Key Lifts stores about you,
            straight away. To remove its access completely, also remove Key Lifts from the connected apps in Hevy.
          </li>
        </ul>
      </section>

      <ConnectButton />

      <footer className={styles.footer}>
        Key Lifts is an independent app that uses the Hevy API. It isn&apos;t made, sponsored or endorsed by Hevy.
      </footer>
    </main>
  );
}

function ConnectButton() {
  return (
    <Form method="post" action="/auth/hevy" reloadDocument>
      <button type="submit" className={styles.button}>
        Connect Hevy
      </button>
    </Form>
  );
}
