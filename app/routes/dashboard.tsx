import { and, eq } from "drizzle-orm";
import { useMemo, useState } from "react";
import { Form, Link, redirect } from "react-router";
import { LiftTrendChart } from "~/components/LiftTrendChart";
import { db } from "~/db/client.server";
import { bodyweights, exerciseMapping, sets, syncState, users } from "~/db/schema";
import { ipfGlPoints, LIFTS, powerlifting, type Lift } from "~/disciplines/powerlifting";
import type { MappingOverride } from "~/domain/classifier";
import { dailyBests, dailySingles, prEvents, type BestSingle } from "~/domain/history";
import { currentBests, DEFAULT_WINDOW_DAYS, nearestBodyweight, totalOf, trendSeries } from "~/domain/totals";
import { formatDate, formatDelta, formatPoints, formatSet, formatWeight } from "~/lib/format";
import { requireUserId } from "~/lib/session.server";
import type { Route } from "./+types/dashboard";
import styles from "./dashboard.module.css";

export function meta() {
  return [{ title: "Dashboard · Key Lifts" }];
}

const LIFT_META: Record<Lift, { label: string; color: string }> = {
  squat: { label: "Squat", color: "var(--lift-squat)" },
  bench: { label: "Bench", color: "var(--lift-bench)" },
  deadlift: { label: "Deadlift", color: "var(--lift-deadlift)" },
};

export async function loader({ request }: Route.LoaderArgs) {
  const userId = await requireUserId(request);
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user) throw redirect("/");
  if (!user.onboardedAt) throw redirect("/onboarding");

  const [[sync], logged, mappings, bws] = await Promise.all([
    db.select().from(syncState).where(eq(syncState.userId, userId)),
    db
      .select({
        performedAt: sets.performedAt,
        exerciseTemplateId: sets.exerciseTemplateId,
        exerciseTitle: sets.exerciseTitle,
        setType: sets.setType,
        weightKg: sets.weightKg,
        reps: sets.reps,
        rpe: sets.rpe,
      })
      .from(sets)
      .where(eq(sets.userId, userId)),
    db.select().from(exerciseMapping).where(and(eq(exerciseMapping.userId, userId), eq(exerciseMapping.source, "user"))),
    db.select({ date: bodyweights.date, kg: bodyweights.kg }).from(bodyweights).where(eq(bodyweights.userId, userId)),
  ]);
  if (!sync?.lastSyncedAt) throw redirect("/sync");

  const overrides = new Map<string, MappingOverride<Lift>>(
    mappings.map((m) => [m.exerciseTemplateId, { lift: m.lift, kind: m.kind }]),
  );
  const daily = dailyBests(logged, powerlifting, overrides);
  const singles = dailySingles(logged, powerlifting, overrides);
  const today = new Date().toISOString().slice(0, 10);

  const current = currentBests(daily, today);
  const bestSingle: Partial<Record<Lift, BestSingle<Lift>>> = {};
  for (const s of singles) {
    const b = bestSingle[s.lift];
    if (!b || s.weightKg > b.weightKg || (s.weightKg === b.weightKg && s.date > b.date)) bestSingle[s.lift] = s;
  }
  const lastTrained: Partial<Record<Lift, string>> = {};
  for (const r of daily) if (r.kind === "competition") lastTrained[r.lift] = r.date;

  const bodyweight = nearestBodyweight(bws, today);
  const glBlockedBy = !user.sex ? ("category" as const) : !bodyweight ? ("bodyweight" as const) : null;
  const gl = (totalKg: number | null) =>
    totalKg !== null && user.sex && bodyweight ? ipfGlPoints(totalKg, bodyweight.kg, user.sex, user.equipment) : null;

  const e1rmTotal = totalOf(LIFTS, Object.fromEntries(LIFTS.flatMap((l) => (current[l] ? [[l, current[l]!.e1rmKg]] : []))));
  const singlesTotal = totalOf(LIFTS, Object.fromEntries(LIFTS.flatMap((l) => (bestSingle[l] ? [[l, bestSingle[l]!.weightKg]] : []))));

  return {
    unit: user.unitPref,
    equipment: user.equipment,
    windowDays: DEFAULT_WINDOW_DAYS,
    lastSyncedAt: sync.lastSyncedAt.toISOString(),
    lifts: LIFTS.map((lift) => ({
      lift,
      current: current[lift] ?? null,
      bestSingle: bestSingle[lift] ?? null,
      lastTrained: lastTrained[lift] ?? null,
    })),
    total: { kg: e1rmTotal, gl: gl(e1rmTotal) },
    singlesTotal: {
      kg: singlesTotal,
      gl: gl(singlesTotal),
      dates: LIFTS.map((l) => bestSingle[l]?.date).filter((d) => d !== undefined),
    },
    bodyweight,
    glBlockedBy,
    trend: trendSeries(daily, LIFTS),
    singles: singles.map((s) => ({ date: s.date, lift: s.lift, weightKg: s.weightKg, rpe: s.rpe })),
    prs: prEvents(daily, singles).slice(-8).reverse(),
  };
}

const RANGES = [
  { id: "3m", label: "3M", days: 91 },
  { id: "6m", label: "6M", days: 182 },
  { id: "1y", label: "1Y", days: 365 },
  { id: "all", label: "All", days: null },
] as const;

export default function Dashboard({ loaderData: d }: Route.ComponentProps) {
  const [range, setRange] = useState<(typeof RANGES)[number]["id"]>("1y");
  const windowLabel = `${d.windowDays / 7} weeks`;

  const { trend, singles } = useMemo(() => {
    const days = RANGES.find((r) => r.id === range)?.days ?? null;
    if (days === null) return { trend: d.trend, singles: d.singles };
    const from = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
    return { trend: d.trend.filter((p) => p.date >= from), singles: d.singles.filter((s) => s.date >= from) };
  }, [range, d.trend, d.singles]);

  return (
    <main className={styles.main}>
      <header className={styles.header}>
        <h1 className={styles.brand}>Key Lifts</h1>
        <nav className={styles.nav} aria-label="Account">
          <span className={styles.muted}>Synced {formatDate(d.lastSyncedAt.slice(0, 10))}</span>
          <Link to="/sync">Sync</Link>
          <Form method="post" action="/auth/disconnect">
            <button type="submit" className={styles.linkButton}>
              Disconnect
            </button>
          </Form>
        </nav>
      </header>

      <section className={styles.totals} aria-labelledby="total-heading">
        <div>
          <h2 id="total-heading" className={styles.label}>
            Estimated total <span className={styles.muted}>· best e1RMs, last {windowLabel}</span>
          </h2>
          {d.total.kg !== null ? (
            <p className={styles.hero}>{formatWeight(d.total.kg, d.unit)}</p>
          ) : (
            <p className={styles.heroEmpty}>Train all three lifts within {windowLabel} to see a total.</p>
          )}
          <GlLine gl={d.total.gl} blockedBy={d.total.kg !== null ? d.glBlockedBy : null} bodyweight={d.bodyweight} unit={d.unit} />
        </div>
        {d.singlesTotal.kg !== null && (
          <div className={styles.secondaryTotal}>
            <h2 className={styles.label}>Best singles total <span className={styles.muted}>· actual lifts, all time</span></h2>
            <p className={styles.figure}>{formatWeight(d.singlesTotal.kg, d.unit)}</p>
            {d.singlesTotal.gl !== null && <p className={styles.muted}>{formatPoints(d.singlesTotal.gl)} GL</p>}
          </div>
        )}
      </section>

      <section className={styles.tiles} aria-label="Lifts">
        {d.lifts.map(({ lift, current, bestSingle, lastTrained }) => (
          <article key={lift} className={styles.tile}>
            <h2 className={styles.tileTitle}>
              <svg width="16" height="8" aria-hidden="true">
                <line x1="0" x2="16" y1="4" y2="4" stroke={LIFT_META[lift].color} strokeWidth="2" strokeLinecap="round" />
              </svg>
              {LIFT_META[lift].label}
            </h2>
            <dl className={styles.stats}>
              <div>
                <dt title={`Best in the last ${windowLabel}`}>Current max</dt>
                <dd className={styles.figure}>{current ? formatWeight(current.e1rmKg, d.unit) : "—"}</dd>
                <dd className={styles.muted}>
                  {current
                    ? `${current.method === "actual" ? "Actual single" : `Est. from ${formatSet(current, d.unit)}`} · ${formatDate(current.date)}`
                    : lastTrained
                      ? `Nothing in the last ${windowLabel} (last ${formatDate(lastTrained)})`
                      : "No sets yet"}
                </dd>
              </div>
              <div>
                <dt>Best single</dt>
                <dd className={styles.figure}>{bestSingle ? formatWeight(bestSingle.weightKg, d.unit) : "—"}</dd>
                <dd className={styles.muted}>
                  {bestSingle
                    ? `${formatDate(bestSingle.date)}${bestSingle.rpe !== null ? ` · RPE ${bestSingle.rpe}` : ""}`
                    : "No singles logged"}
                </dd>
              </div>
            </dl>
          </article>
        ))}
      </section>

      <section className={styles.card} aria-labelledby="chart-heading">
        <div className={styles.chartHeader}>
          <h2 id="chart-heading" className={styles.sectionTitle}>Estimated 1RM over time</h2>
          <div className={styles.segmented} role="radiogroup" aria-label="Date range">
            {RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                role="radio"
                aria-checked={range === r.id}
                className={styles.segment}
                onClick={() => setRange(r.id)}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
        <LiftTrendChart
          lifts={LIFTS.map((l) => ({ id: l, ...LIFT_META[l] }))}
          trend={trend}
          singles={singles}
          unit={d.unit}
          windowLabel={windowLabel}
        />
      </section>

      <section className={styles.card} aria-labelledby="prs-heading">
        <h2 id="prs-heading" className={styles.sectionTitle}>Recent PRs</h2>
        {d.prs.length === 0 ? (
          <p className={styles.muted}>No PRs yet. They'll show up here as you beat your bests.</p>
        ) : (
          <ul className={styles.prs}>
            {d.prs.map((pr) => (
              <li key={`${pr.date}${pr.lift}${pr.type}`}>
                <span className={styles.prDate}>{formatDate(pr.date)}</span>
                <span>
                  {LIFT_META[pr.lift].label} {pr.type === "single" ? "single" : "e1RM (est.)"}{" "}
                  <strong>{formatWeight(pr.kg, d.unit)}</strong>
                </span>
                {pr.previousKg !== null && (
                  <span className={styles.muted}>{formatDelta(pr.kg - pr.previousKg, d.unit)}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className={styles.footnote}>
        e1RM is estimated from your heaviest sets: RPE chart when RPE is logged, otherwise Epley. Warmups, dropsets and
        sets over 10 reps are ignored. GL uses IPF {d.equipment === "raw" ? "classic" : "equipped"} coefficients
        {d.bodyweight ? ` and your bodyweight from ${formatDate(d.bodyweight.date)}` : ""}.
      </p>
    </main>
  );
}

function GlLine({
  gl,
  blockedBy,
  bodyweight,
  unit,
}: {
  gl: number | null;
  blockedBy: "category" | "bodyweight" | null;
  bodyweight: { kg: number; date: string } | null;
  unit: "kg" | "lb";
}) {
  if (gl !== null) {
    return (
      <p className={styles.gl}>
        <strong>{formatPoints(gl)}</strong> GL points{" "}
        {bodyweight && <span className={styles.muted}>at {formatWeight(bodyweight.kg, unit)} bodyweight</span>}
      </p>
    );
  }
  if (blockedBy === "category") {
    return (
      <p className={styles.muted}>
        GL points hidden. <Link to="/onboarding?edit=1">Set your category</Link> to see them.
      </p>
    );
  }
  if (blockedBy === "bodyweight") {
    return (
      <p className={styles.muted}>
        GL points need a bodyweight. <Link to="/onboarding?edit=1">Add your bodyweight</Link>.
      </p>
    );
  }
  return null;
}
