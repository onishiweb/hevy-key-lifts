import { useMemo, useState } from "react";
import { Link } from "react-router";
import { BasisToggle, useBasis } from "~/components/BasisToggle";
import { Delta } from "~/components/Delta";
import { HeroNumber } from "~/components/HeroNumber";
import { LiftTrendChart } from "~/components/LiftTrendChart";
import { LIFTS, SCORE_LABEL, scoreTotal, type Lift } from "~/disciplines/powerlifting";
import { bestSinglePerLift, prEvents } from "~/domain/history";
import { bestSingleSeries, currentBests, DEFAULT_WINDOW_DAYS, liftSeries, nearestBodyweight, totalOf } from "~/domain/totals";
import { basisFromCookie } from "~/lib/basis";
import { formatDate, formatPoints, formatSet, formatWeight } from "~/lib/format";
import { loadLiftData } from "~/lib/lift-data.server";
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
  const { user, lastSyncedAt, daily, singles, bodyweights: bws, today } = await loadLiftData(userId);

  const current = currentBests(daily, today);
  const bestSingle = bestSinglePerLift(singles);
  const lastTrained: Partial<Record<Lift, string>> = {};
  for (const r of daily) if (r.kind === "competition") lastTrained[r.lift] = r.date;

  const bodyweight = nearestBodyweight(bws, today);
  const glBlockedBy = !user.sex ? ("category" as const) : !bodyweight ? ("bodyweight" as const) : null;
  const gl = (totalKg: number | null) =>
    totalKg !== null && user.sex && bodyweight
      ? scoreTotal(user.scorePref, totalKg, bodyweight.kg, user.sex, user.equipment)
      : null;

  const e1rmTotal = totalOf(LIFTS, Object.fromEntries(LIFTS.flatMap((l) => (current[l] ? [[l, current[l]!.e1rmKg]] : []))));
  const singlesTotal = totalOf(LIFTS, Object.fromEntries(LIFTS.flatMap((l) => (bestSingle[l] ? [[l, bestSingle[l]!.weightKg]] : []))));

  return {
    basis: basisFromCookie(request.headers.get("Cookie")),
    unit: user.unitPref,
    equipment: user.equipment,
    windowDays: DEFAULT_WINDOW_DAYS,
    lastSyncedAt: lastSyncedAt.toISOString(),
    /** Nothing in their history counts as a competition lift (custom names not mapped yet?). */
    noLiftsFound: Object.keys(lastTrained).length === 0,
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
    },
    bodyweight,
    glBlockedBy,
    scoreLabel: SCORE_LABEL[user.scorePref],
    scoreKind: user.scorePref,
    series: { estimated: liftSeries(daily, LIFTS), actual: bestSingleSeries(singles, LIFTS) },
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

  const [basis, setBasis] = useBasis(d.basis);
  const actual = basis === "actual";
  const totals = {
    estimated: { ...d.total, label: "Estimated total", note: `best e1RMs, last ${windowLabel}` },
    actual: { ...d.singlesTotal, label: "Actual total", note: "best singles, all time" },
  };
  const primary = totals[basis];
  const secondary = totals[actual ? "estimated" : "actual"];

  const from = useMemo(() => {
    const days = RANGES.find((r) => r.id === range)?.days ?? null;
    return days === null ? null : new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  }, [range]);

  return (
    <main className={styles.main}>
      <h1 className={styles.visuallyHidden}>Dashboard</h1>

      <section className={styles.totals} aria-labelledby="total-heading">
        <div className={styles.totalsHeader}>
          <h2 id="total-heading" className={styles.eyebrow}>
            {primary.label} <span className={styles.eyebrowNote}>· {primary.note}</span>
          </h2>
          <BasisToggle basis={basis} onChange={setBasis} />
        </div>
        {primary.kg !== null ? (
          <p className={styles.heroLine}>
            <HeroNumber value={formatWeight(primary.kg, d.unit, { suffix: false })} unit={d.unit} />
          </p>
        ) : d.noLiftsFound ? (
          <p className={styles.heroEmpty}>
            No squat, bench or deadlift found in your Hevy history yet. Key Lifts counts Hevy&apos;s Squat (Barbell), Bench
            Press (Barbell) and Deadlift (Barbell or Sumo). Logged them under your own exercise names?{" "}
            <Link to="/settings">Match them up in Settings</Link>.
          </p>
        ) : (
          <p className={styles.heroEmpty}>
            {actual
              ? "Log a single on all three lifts to see your actual total."
              : `Train all three lifts within ${windowLabel} to see a total.`}
          </p>
        )}
        <div className={styles.totalsMeta}>
          <GlLine gl={primary.gl} label={d.scoreLabel} blockedBy={primary.kg !== null ? d.glBlockedBy : null} bodyweight={d.bodyweight} unit={d.unit} />
          {secondary.kg !== null && (
            <div className={styles.secondaryTotal}>
              <h2 className={styles.label}>
                {secondary.label} <span className={styles.muted}>· {secondary.note}</span>
              </h2>
              <p className={styles.secondaryFigure}>
                {formatWeight(secondary.kg, d.unit)}
                {secondary.gl !== null && (
                  <span className={styles.secondaryScore}>
                    {formatPoints(secondary.gl)} {d.scoreLabel}
                  </span>
                )}
              </p>
            </div>
          )}
        </div>
      </section>

      <section className={styles.tiles} aria-label="Lifts">
        {d.lifts.map(({ lift, current, bestSingle, lastTrained }) => {
          const maxStat = (
            <div key="max">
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
          );
          const singleStat = (
            <div key="single">
              <dt>Best single</dt>
              <dd className={styles.figure}>{bestSingle ? formatWeight(bestSingle.weightKg, d.unit) : "—"}</dd>
              <dd className={styles.muted}>
                {bestSingle
                  ? `${formatDate(bestSingle.date)}${bestSingle.rpe !== null ? ` · RPE ${bestSingle.rpe}` : ""}`
                  : "No singles logged"}
              </dd>
            </div>
          );
          return (
          <article key={lift} className={styles.tile}>
            <h2 className={styles.tileTitle}>
              <svg width="16" height="8" aria-hidden="true">
                <line x1="0" x2="16" y1="4" y2="4" stroke={LIFT_META[lift].color} strokeWidth="2" strokeLinecap="round" />
              </svg>
              <Link to={`/lift/${lift}`} className={styles.tileLink}>
                {LIFT_META[lift].label}
              </Link>
            </h2>
            <dl className={styles.stats}>{actual ? [singleStat, maxStat] : [maxStat, singleStat]}</dl>
          </article>
          );
        })}
      </section>

      <section className={styles.card} aria-labelledby="chart-heading">
        <div className={styles.chartHeader}>
          <h2 id="chart-heading" className={styles.sectionTitle}>{actual ? "Best single over time" : "Estimated 1RM over time"}</h2>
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
          basis={basis}
          series={d.series[basis]}
          singles={d.singles}
          unit={d.unit}
          windowDays={d.windowDays}
          from={from}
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
                  <Delta kg={pr.kg - pr.previousKg} unit={d.unit} />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className={styles.footnote}>
        e1RM is estimated from your heaviest sets: RPE chart when RPE is logged, otherwise Epley. Warmups, dropsets and
        sets over 10 reps are ignored.{" "}
        {d.scoreKind === "gl"
          ? `GL uses IPF ${d.equipment === "raw" ? "classic" : "equipped"} coefficients`
          : "DOTS uses the standard men's/women's formula (no equipment adjustment)"}
        {d.bodyweight ? ` and your bodyweight from ${formatDate(d.bodyweight.date)}` : ""}. Change the score in{" "}
        <Link to="/settings#profile">Settings</Link>.
      </p>
    </main>
  );
}

function GlLine({
  gl,
  label,
  blockedBy,
  bodyweight,
  unit,
}: {
  gl: number | null;
  label: string;
  blockedBy: "category" | "bodyweight" | null;
  bodyweight: { kg: number; date: string } | null;
  unit: "kg" | "lb";
}) {
  if (gl !== null) {
    return (
      <p className={styles.gl}>
        <strong>{formatPoints(gl)}</strong> {label} points{" "}
        {bodyweight && <span className={styles.muted}>at {formatWeight(bodyweight.kg, unit)} bodyweight</span>}
      </p>
    );
  }
  if (blockedBy === "category") {
    return (
      <p className={styles.muted}>
        {label} points hidden. <Link to="/settings#profile">Set your category</Link> to see them.
      </p>
    );
  }
  if (blockedBy === "bodyweight") {
    return (
      <p className={styles.muted}>
        {label} points need a bodyweight. <Link to="/settings#bodyweight">Add your bodyweight</Link>.
      </p>
    );
  }
  return null;
}
