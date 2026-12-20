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

export default function Home() {
  return (
    <main className={styles.main}>
      <h1 className={styles.title}>Key Lifts</h1>
      <p className={styles.lede}>
        Your squat, bench and deadlift from Hevy, as estimated maxes, totals
        and GL points over time.
      </p>
      <p className={styles.muted}>Connect with Hevy is coming soon.</p>
    </main>
  );
}
