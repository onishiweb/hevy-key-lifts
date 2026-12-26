import { useMemo, useState } from "react";
import { data, Link } from "react-router";
import { BasisToggle, useBasis } from "~/components/BasisToggle";
import { LiftTrendChart } from "~/components/LiftTrendChart";
import { LIFTS, type Lift } from "~/disciplines/powerlifting";
import type { DailyBest } from "~/domain/history";
import { bestSingleSeries, currentBests, DEFAULT_WINDOW_DAYS, liftSeries, variationSummaries } from "~/domain/totals";
import { basisFromCookie } from "~/lib/basis";
import { formatDate, formatSet, formatWeight } from "~/lib/format";
import { loadLiftData } from "~/lib/lift-data.server";
import { requireUserId } from "~/lib/session.server";
import type { Route } from "./+types/lift";
import styles from "./lift.module.css";

const LIFT_META: Record<Lift, { label: string; color: string }> = {
  squat: { label: "Squat", color: "var(--lift-squat)" },
  bench: { label: "Bench", color: "var(--lift-bench)" },
  deadlift: { label: "Deadlift", color: "var(--lift-deadlift)" },
};

const isLift = (v: string | undefined): v is Lift => LIFTS.includes(v as Lift);

export function meta({ params }: Route.MetaArgs) {
  const label = isLift(params.lift) ? LIFT_META[params.lift].label : "Lift";
  return [{ title: `${label} · Key Lifts` }];
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const lift = params.lift;
  if (!isLift(lift)) throw data("Not found", { status: 404 });
  const userId = await requireUserId(request);
  const { user, daily, singles, today } = await loadLiftData(userId);

  const competition = daily.filter((r) => r.lift === lift && r.kind === "competition");
  const current = currentBests(daily, today)[lift] ?? null;
  const bestEver = competition.reduce<DailyBest<Lift> | null>((a, r) => (!a || r.e1rmKg > a.e1rmKg ? r : a), null);
  const liftSingles = singles.filter((s) => s.lift === lift);
  const bestSingle = liftSingles.reduce<(typeof liftSingles)[number] | null>(
    (a, s) => (!a || s.weightKg > a.weightKg || (s.weightKg === a.weightKg && s.date > a.date) ? s : a),
    null,
  );
  const windowStart = new Date(Date.parse(`${today}T00:00:00Z`) - DEFAULT_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10);

  return {
    lift,
    basis: basisFromCookie(request.headers.get("Cookie")),
    unit: user.unitPref,
    windowDays: DEFAULT_WINDOW_DAYS,
    current,
    bestEver,
    bestSingle,
    sessionsInWindow: competition.filter((r) => r.date > windowStart).length,
    series: { estimated: liftSeries(daily, [lift])[lift], actual: bestSingleSeries(liftSingles, [lift])[lift] },
    singles: liftSingles.map((s) => ({ date: s.date, lift: "competition", weightKg: s.weightKg, rpe: s.rpe })),
    variations: variationSummaries(daily, lift, today, current?.e1rmKg ?? null),
    recentSessions: competition.slice(-12).reverse(),
  };
}

const RANGES = [
  { id: "3m", label: "3M", days: 91 },
  { id: "6m", label: "6M", days: 182 },
  { id: "1y", label: "1Y", days: 365 },
  { id: "all", label: "All", days: null },
] as const;

const pct = (r: number) => `${Math.round(r * 100)}%`;

export default function LiftPage({ loaderData: d }: Route.ComponentProps) {
  const meta = LIFT_META[d.lift];
  const windowLabel = `${d.windowDays / 7} weeks`;
  const [basis, setBasis] = useBasis(d.basis);
  const actual = basis === "actual";
  const [range, setRange] = useState<(typeof RANGES)[number]["id"]>("1y");
  const from = useMemo(() => {
    const days = RANGES.find((r) => r.id === range)?.days ?? null;
    return days === null ? null : new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  }, [range]);

  const competitionLine = { id: "competition", label: `${meta.label} (competition)`, color: meta.color };
  // Variations done in the selected range come first; the rest follow, collapsed.
  const inRange = d.variations.filter((v) => from === null || v.lastDate >= from);
  const outOfRange = d.variations.filter((v) => from !== null && v.lastDate < from);

  const maxStat = (
    <div key="max" className={styles.stat}>
      <dt>Current max <span className={styles.muted}>· last {windowLabel}</span></dt>
      <dd className={styles.figure}>{d.current ? formatWeight(d.current.e1rmKg, d.unit) : "—"}</dd>
      <dd className={styles.muted}>
        {d.current
          ? `${d.current.method === "actual" ? "Actual single" : `Est. from ${formatSet(d.current, d.unit)}`} · ${formatDate(d.current.date)}`
          : `No ${meta.label.toLowerCase()} in the last ${windowLabel}`}
      </dd>
    </div>
  );
  const singleStat = (
    <div key="single" className={styles.stat}>
      <dt>Best single</dt>
      <dd className={styles.figure}>{d.bestSingle ? formatWeight(d.bestSingle.weightKg, d.unit) : "—"}</dd>
      <dd className={styles.muted}>
        {d.bestSingle
          ? `${formatDate(d.bestSingle.date)}${d.bestSingle.rpe !== null ? ` · RPE ${d.bestSingle.rpe}` : ""}`
          : "No singles logged"}
      </dd>
    </div>
  );

  return (
    <main className={styles.main}>
      <h1 className={styles.title}>
        <svg width="20" height="10" aria-hidden="true">
          <line x1="1" x2="19" y1="5" y2="5" stroke={meta.color} strokeWidth="3" strokeLinecap="round" />
        </svg>
        {meta.label}
      </h1>

      <dl className={styles.stats}>
        {actual ? [singleStat, maxStat] : [maxStat, singleStat]}
        <div className={styles.stat}>
          <dt>Best e1RM <span className={styles.muted}>· all time</span></dt>
          <dd className={styles.figure}>{d.bestEver ? formatWeight(d.bestEver.e1rmKg, d.unit) : "—"}</dd>
          <dd className={styles.muted}>
            {d.bestEver
              ? `${d.bestEver.method === "actual" ? "Actual single" : `Est. from ${formatSet(d.bestEver, d.unit)}`} · ${formatDate(d.bestEver.date)}`
              : "No sets yet"}
          </dd>
        </div>
        <div className={styles.stat}>
          <dt>Sessions <span className={styles.muted}>· last {windowLabel}</span></dt>
          <dd className={styles.figure}>{d.sessionsInWindow}</dd>
          <dd className={styles.muted}>competition {meta.label.toLowerCase()}</dd>
        </div>
      </dl>

      <div className={styles.filters}>
        <div className={styles.segmented} role="radiogroup" aria-label="Date range for this page">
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
        <BasisToggle basis={basis} onChange={setBasis} />
      </div>

      <section className={styles.card} aria-labelledby="comp-heading">
        <h2 id="comp-heading" className={styles.sectionTitle}>Competition {meta.label.toLowerCase()}: {actual ? "best single" : "estimated 1RM"}</h2>
        <LiftTrendChart
          lifts={[competitionLine]}
          basis={basis}
          series={{ competition: d.series[basis] }}
          singles={d.singles}
          unit={d.unit}
          windowDays={d.windowDays}
          from={from}
        />
      </section>

      <section aria-labelledby="var-heading">
        <h2 id="var-heading" className={styles.sectionTitle}>Variations</h2>
        <p className={styles.muted}>
          Each variation against your competition {meta.label.toLowerCase()} (grey). Variations never count towards
          your competition max or total. “Of comp” compares each variation's best in the last {windowLabel} with your
          current max.{actual && " These charts always use estimates, because variations are rarely done as singles."}
        </p>

        {d.variations.length === 0 ? (
          <p className={styles.empty}>
            No {meta.label.toLowerCase()} variations found. Custom exercises are matched by name (pause, pin, tempo,
            deficit…). <Link to="/settings#mapping">Map exercises in Settings</Link>.
          </p>
        ) : (
          <>
            <div className={styles.grid}>
              {inRange.map((v) => (
                <article key={v.exerciseTemplateId} className={styles.card}>
                  <h3 className={styles.varTitle}>
                    <svg width="16" height="8" aria-hidden="true">
                      <line x1="0" x2="16" y1="4" y2="4" stroke={meta.color} strokeWidth="2" strokeLinecap="round" />
                    </svg>
                    {v.exerciseTitle}
                    <span className={styles.vs}>
                      vs
                      <svg width="16" height="8" aria-hidden="true">
                        <line x1="0" x2="16" y1="4" y2="4" stroke="var(--chart-axis)" strokeWidth="1.5" strokeLinecap="round" />
                      </svg>
                      comp
                    </span>
                  </h3>
                  <dl className={styles.varStats}>
                    <div>
                      <dt>Recent best</dt>
                      <dd>{v.recentBestKg !== null ? formatWeight(v.recentBestKg, d.unit) : "—"}</dd>
                    </div>
                    <div>
                      <dt>Of comp</dt>
                      <dd>{v.ofCompetition !== null ? pct(v.ofCompetition) : "—"}</dd>
                    </div>
                    <div>
                      <dt>All-time best</dt>
                      <dd>
                        {formatWeight(v.bestKg, d.unit)} <span className={styles.muted}>{formatDate(v.bestDate)}</span>
                      </dd>
                    </div>
                    <div>
                      <dt>Sessions</dt>
                      <dd>
                        {v.sessions} <span className={styles.muted}>· last {formatDate(v.lastDate)}</span>
                      </dd>
                    </div>
                  </dl>
                  <LiftTrendChart
                    lifts={[
                      { id: "competition", label: "Competition", color: "var(--chart-axis)", reference: true },
                      { id: v.exerciseTemplateId, label: v.exerciseTitle, color: meta.color },
                    ]}
                    series={{ competition: d.series.estimated, [v.exerciseTemplateId]: v.series }}
                    singles={[]}
                    unit={d.unit}
                    windowDays={d.windowDays}
                    from={from}
                    height={180}
                    compact
                  />
                </article>
              ))}
            </div>

            {outOfRange.length > 0 && (
              <details className={styles.older}>
                <summary>
                  {outOfRange.length} variation{outOfRange.length === 1 ? "" : "s"} not done in this range
                </summary>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th scope="col">Exercise</th>
                      <th scope="col">Sessions</th>
                      <th scope="col">Last done</th>
                      <th scope="col">All-time best (est.)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {outOfRange.map((v) => (
                      <tr key={v.exerciseTemplateId}>
                        <th scope="row">{v.exerciseTitle}</th>
                        <td>{v.sessions}</td>
                        <td>{formatDate(v.lastDate)}</td>
                        <td>{formatWeight(v.bestKg, d.unit)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            )}
          </>
        )}
      </section>

      <section className={styles.card} aria-labelledby="sessions-heading">
        <h2 id="sessions-heading" className={styles.sectionTitle}>Recent sessions</h2>
        {d.recentSessions.length === 0 ? (
          <p className={styles.muted}>No competition {meta.label.toLowerCase()} sessions yet.</p>
        ) : (
          <div className={styles.tableScroll}>
            <table className={styles.table}>
              <caption className={styles.caption}>The set behind each day's number. Warmups and sets over 10 reps are ignored.</caption>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Exercise</th>
                  <th scope="col">Best set</th>
                  <th scope="col">e1RM</th>
                  <th scope="col">Method</th>
                </tr>
              </thead>
              <tbody>
                {d.recentSessions.map((r) => (
                  <tr key={r.date}>
                    <th scope="row">{formatDate(r.date)}</th>
                    <td>{r.exerciseTitle}</td>
                    <td>{formatSet(r, d.unit)}</td>
                    <td>{formatWeight(r.e1rmKg, d.unit)}</td>
                    <td className={styles.muted}>{r.method === "actual" ? "actual single" : r.method === "rpe" ? "RPE chart" : "Epley"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
