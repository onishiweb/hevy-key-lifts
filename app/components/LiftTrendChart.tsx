import { AxisBottom, AxisLeft } from "@visx/axis";
import { curveStepAfter } from "@visx/curve";
import { localPoint } from "@visx/event";
import { Group } from "@visx/group";
import { scaleLinear, scaleUtc } from "@visx/scale";
import { LinePath } from "@visx/shape";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Basis } from "~/lib/basis";
import { formatDate, formatWeight, toUnit, type Unit } from "~/lib/format";
import { useFirstPlay } from "~/lib/use-first-play";
import styles from "./LiftTrendChart.module.css";

export type ChartLift = {
  id: string;
  label: string;
  color: string;
  /** Context line (e.g. competition behind a variation): thinner, drawn first. */
  reference?: boolean;
};
export type ChartSeriesPoint = {
  date: string;
  kg: number;
  breakBefore: boolean;
  daysSincePrevious: number | null;
};
export type ChartSingle = { date: string; lift: string; weightKg: number; rpe: number | null };

type Props = {
  lifts: readonly ChartLift[];
  /** What the lines show: rolling best e1RM, or best single to date. Changes wording and whether values go stale. */
  basis?: Basis;
  /** Per lift: the line's value on each day it has one (kg). */
  series: Readonly<Record<string, readonly ChartSeriesPoint[]>>;
  /** Heaviest actual single per lift per day (kg). */
  singles: readonly ChartSingle[];
  unit: Unit;
  windowDays: number;
  /** First date shown (ISO), or null for all data. */
  from: string | null;
  height?: number;
  /** Small multiple: no legend list (the card heading names the lines). */
  compact?: boolean;
};

const FULL_MARGIN = { top: 16, right: 88, bottom: 32, left: 48 };
const COMPACT_MARGIN = { top: 12, right: 40, bottom: 28, left: 40 };
const LABEL_MIN_GAP = 16;
const DAY_MS = 86_400_000;

const toTime = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const AXIS_FMT = new Intl.DateTimeFormat("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });
/** Under ~4 months the ticks are days or weeks apart: label them with the day. */
const AXIS_DAY_FMT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const DAY_TICKS_UNDER_MS = 120 * DAY_MS;

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => entry && setWidth(Math.round(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Split a lift's points into continuous runs; a break starts a new run. */
function runs(points: readonly ChartSeriesPoint[]) {
  const out: ChartSeriesPoint[][] = [];
  for (const p of points) {
    if (out.length === 0 || p.breakBefore) out.push([p]);
    else out[out.length - 1]!.push(p);
  }
  return out;
}

type LiftStatus =
  | { kind: "none" }
  | { kind: "session"; kg: number }
  | { kind: "carried"; kg: number; since: string }
  | { kind: "stale"; kg: number; since: string; weeks: number };

/** What a lift's line means on a given date (step semantics, honest about breaks). Null window: values never go stale. */
function statusAt(points: readonly ChartSeriesPoint[], date: string, windowDays: number | null): LiftStatus {
  let last: ChartSeriesPoint | null = null;
  for (const p of points) {
    if (p.date > date) break;
    last = p;
  }
  if (!last) return { kind: "none" };
  if (last.date === date) return { kind: "session", kg: last.kg };
  const days = Math.round((toTime(date) - toTime(last.date)) / DAY_MS);
  return windowDays !== null && days > windowDays
    ? { kind: "stale", kg: last.kg, since: last.date, weeks: Math.floor(days / 7) }
    : { kind: "carried", kg: last.kg, since: last.date };
}

/** Under two weeks of data (even a single day) is centred in a two-week span. */
const MIN_SPAN_MS = 14 * DAY_MS;
function xDomain(start: string, end: string): [number, number] {
  const [a, b] = [toTime(start), toTime(end)];
  if (b - a >= MIN_SPAN_MS) return [a, b];
  const mid = (a + b) / 2;
  return [mid - MIN_SPAN_MS / 2, mid + MIN_SPAN_MS / 2];
}

export function LiftTrendChart({ lifts, basis = "estimated", series, singles, unit, windowDays, from, height: HEIGHT = 300, compact = false }: Props) {
  const MARGIN = compact ? COMPACT_MARGIN : FULL_MARGIN;
  const [wrapRef, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const clipId = useId();
  const innerW = Math.max(0, width - MARGIN.left - MARGIN.right);
  const innerH = HEIGHT - MARGIN.top - MARGIN.bottom;
  const windowLabel = `${windowDays / 7} weeks`;
  const actual = basis === "actual";

  const allDates = useMemo(() => {
    const set = new Set<string>();
    for (const l of lifts) for (const p of series[l.id] ?? []) set.add(p.date);
    for (const s of singles) set.add(s.date);
    return [...set].sort();
  }, [lifts, series, singles]);

  // Start at the range's start, or at the first logged day if that's later, so
  // a short history fills the chart instead of sitting at the right edge.
  const first = allDates[0] ?? "";
  const start = from && from > first ? from : first;
  const end = allDates[allDates.length - 1] ?? "";
  // Hover stops: training days inside the range.
  const stops = useMemo(() => allDates.filter((d) => d >= start), [allDates, start]);

  const { x, y } = useMemo(() => {
    const values: number[] = [];
    for (const l of lifts) {
      const pts = series[l.id] ?? [];
      // Points in range, plus the one carried in from before the range start.
      const before = pts.filter((p) => p.date < start).at(-1);
      for (const p of pts) if (p.date >= start) values.push(p.kg);
      if (before && pts.some((p) => p.date >= start && !p.breakBefore)) values.push(before.kg);
    }
    for (const s of singles) if (s.date >= start) values.push(s.weightKg);
    const shown = values.map((kg) => toUnit(kg, unit));
    const lo = shown.length ? Math.min(...shown) : 0;
    const hi = shown.length ? Math.max(...shown) : 100;
    const pad = Math.max(5, (hi - lo) * 0.08);
    return {
      x: scaleUtc({ domain: xDomain(start, end), range: [0, innerW] }),
      y: scaleLinear({ domain: [Math.max(0, lo - pad), hi + pad], range: [innerH, 0], nice: true }),
    };
  }, [lifts, series, singles, unit, start, end, innerW, innerH]);

  const singlesByDate = useMemo(() => {
    const m = new Map<string, ChartSingle[]>();
    for (const s of singles) m.set(s.date, [...(m.get(s.date) ?? []), s]);
    return m;
  }, [singles]);

  // Readout width, measured after render so it can be centred on the crosshair.
  const tooltipRef = useRef<HTMLDivElement>(null);
  const [tooltipWidth, setTooltipWidth] = useState(0);
  useLayoutEffect(() => {
    setTooltipWidth(tooltipRef.current?.offsetWidth ?? 0);
  }, [active, width]);

  // Intro: on a full page load the lines draw left to right, once the plot is
  // scrolled into view (the chart usually starts below the fold on phones).
  const svgRef = useRef<SVGSVGElement>(null);
  const firstPlay = useFirstPlay("chart");
  const [intro, setIntro] = useState<"waiting" | "playing" | "done">(firstPlay ? "waiting" : "done");
  const isEmpty = stops.length === 0;
  useEffect(() => {
    const el = svgRef.current;
    if (!el || intro !== "waiting") return;
    const io = new IntersectionObserver(([entry]) => entry?.isIntersecting && setIntro("playing"), { threshold: 0.4 });
    io.observe(el);
    return () => io.disconnect();
  }, [intro, isEmpty]);

  if (isEmpty) {
    return (
      <p className={styles.empty}>
        {actual
          ? "No competition singles in this range. Try a longer range, or switch to estimated."
          : "No competition sets in this range."}
      </p>
    );
  }

  const px = (p: { date: string }) => x(toTime(p.date));
  const py = (kg: number) => y(toUnit(kg, unit));

  // Direct end labels at each lift's last point, hidden if any two collide
  // (the legend and tooltip carry identity then; labels are never stacked).
  const ends = lifts
    .map((l) => {
      const last = (series[l.id] ?? []).filter((p) => p.date >= start).at(-1);
      return last ? { lift: l, y: py(last.kg), kg: last.kg } : null;
    })
    .filter((e) => e !== null);
  const sortedYs = ends.map((e) => e.y).sort((a, b) => a - b);
  const labelsFit = sortedYs.every((v, i) => i === 0 || v - sortedYs[i - 1]! >= LABEL_MIN_GAP);

  const activeDate = active !== null ? stops[active] : undefined;
  const activeX = activeDate ? x(toTime(activeDate)) : 0;
  // Centred on the crosshair, kept inside the chart.
  const tooltipLeft = Math.max(0, Math.min(MARGIN.left + activeX - tooltipWidth / 2, width - tooltipWidth));
  const hasBreaks = lifts.some((l) => (series[l.id] ?? []).some((p) => p.breakBefore && p.date >= start));

  function nearestIndex(mouseX: number) {
    const t = x.invert(mouseX).getTime();
    let best = 0;
    for (let i = 1; i < stops.length; i++) {
      if (Math.abs(toTime(stops[i]!) - t) < Math.abs(toTime(stops[best]!) - t)) best = i;
    }
    return best;
  }

  return (
    <div className={styles.wrap} ref={wrapRef}>
      {!compact && (
      <ul className={styles.legend} aria-label="Legend">
        {lifts.map((l) => (
          <li key={l.id}>
            <svg width="16" height="8" aria-hidden="true">
              <line x1="0" x2="16" y1="4" y2="4" stroke={l.color} strokeWidth="2" strokeLinecap="round" />
            </svg>
            {l.label}
          </li>
        ))}
        <li className={styles.legendNote}>
          <svg width="10" height="10" aria-hidden="true">
            <circle cx="5" cy="5" r="4" fill="var(--text-muted)" />
          </svg>
          Actual single
        </li>
        {hasBreaks && (
          <li className={styles.legendNote}>
            <svg width="18" height="8" aria-hidden="true">
              <line x1="1" x2="17" y1="4" y2="4" stroke="var(--text-muted)" strokeWidth="1.5" strokeDasharray="0.1 4" strokeLinecap="round" />
            </svg>
            No sets for {windowLabel}+
          </li>
        )}
        <li className={styles.legendNote}>
          {actual ? "Lines: heaviest single to date (actual)" : `Lines: best e1RM over the previous ${windowLabel} (estimated)`}
        </li>
      </ul>
      )}

      <div className={styles.plot}>
        {/* Hover readout: anchored to the top edge of the plot area and growing
            upward, so it may cover the legend or title but never the data. */}
        <div className={styles.readout} style={{ top: MARGIN.top }}>
          {activeDate && (
            <div
              ref={tooltipRef}
              className={styles.tooltip}
              role="status"
              style={{ left: tooltipLeft }}
            >
              <span className={styles.tooltipDate}>{formatDate(activeDate)}</span>
              {lifts.map((l) => {
                const st = statusAt(series[l.id] ?? [], activeDate, actual ? null : windowDays);
                const single = singlesByDate.get(activeDate)?.find((s) => s.lift === l.id);
                return (
                  <div key={l.id} className={styles.tooltipRow}>
                    <svg width="12" height="8" aria-hidden="true">
                      <line x1="0" x2="12" y1="4" y2="4" stroke={l.color} strokeWidth="2" strokeLinecap="round" />
                    </svg>
                    {st.kind === "none" ? (
                      <>
                        <strong>—</strong>
                        <span className={styles.tooltipName}>{l.label}</span>
                      </>
                    ) : st.kind === "stale" ? (
                      <span className={styles.tooltipName}>
                        {l.label}: no sets for {st.weeks} weeks (last {formatWeight(st.kg, unit)}, {formatDate(st.since)})
                      </span>
                    ) : (
                      <>
                        <strong>{formatWeight(st.kg, unit)}</strong>
                        <span className={styles.tooltipName}>
                          {l.label}
                          {st.kind === "carried" && ` · as of ${formatDate(st.since)}`}
                          {single && ` · single ${formatWeight(single.weightKg, unit)}${single.rpe !== null ? ` @${single.rpe}` : ""}`}
                        </span>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <svg
          ref={svgRef}
          className={intro === "done" ? undefined : styles[intro]}
          // The wipe and the label fade finish together, so the first end event means both are over.
          onAnimationEnd={() => setIntro("done")}
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={`${actual ? "Heaviest single to date" : "Estimated one-rep max over time"} for ${lifts.map((l) => l.label).join(", ")}, in ${unit}. A data table follows.`}
        >
          <defs>
            <clipPath id={clipId}>
              <rect className={styles.reveal} x={-6} y={-6} width={innerW + 12} height={innerH + 12} />
            </clipPath>
          </defs>
          <Group left={MARGIN.left} top={MARGIN.top}>
            {y.ticks(5).map((t) => (
              <line key={t} x1={0} x2={innerW} y1={y(t)} y2={y(t)} stroke="var(--chart-grid)" strokeWidth={1} shapeRendering="crispEdges" />
            ))}

            <g clipPath={`url(#${clipId})`}>
              {[...lifts].sort((a, b) => Number(!!b.reference) - Number(!!a.reference)).map((l) => {
                const pts = series[l.id] ?? [];
                return (
                  <g key={l.id}>
                    {/* Breaks: a faint dotted bridge, so the line is continuous but the gap isn't hidden. */}
                    {pts.map((p, i) =>
                      p.breakBefore && i > 0 ? (
                        <line
                          key={`gap-${p.date}`}
                          x1={px(pts[i - 1]!)}
                          y1={py(pts[i - 1]!.kg)}
                          x2={px(p)}
                          y2={py(p.kg)}
                          stroke={l.color}
                          strokeOpacity={0.55}
                          strokeWidth={1.5}
                          strokeDasharray="0.1 5"
                          strokeLinecap="round"
                        />
                      ) : null,
                    )}
                    {runs(pts).map((run) =>
                      run.length === 1 ? (
                        // A lone session (no line to draw): mark it so it's visible.
                        <circle
                          key={run[0]!.date}
                          cx={px(run[0]!)}
                          cy={py(run[0]!.kg)}
                          r={4}
                          fill={l.color}
                          stroke="var(--surface)"
                          strokeWidth={2}
                        />
                      ) : (
                      <LinePath
                        key={run[0]!.date}
                        data={run}
                        x={px}
                        y={(p) => py(p.kg)}
                        curve={curveStepAfter}
                        stroke={l.color}
                        strokeWidth={l.reference ? 1.5 : 2}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                      ),
                    )}
                  </g>
                );
              })}

              {singles.map((s) => {
                const lift = lifts.find((l) => l.id === s.lift);
                if (!lift || s.date < start) return null;
                return (
                  <circle
                    key={`${s.date}${s.lift}`}
                    cx={px(s)}
                    cy={py(s.weightKg)}
                    r={4.5}
                    fill={lift.color}
                    stroke="var(--surface)"
                    strokeWidth={2}
                  />
                );
              })}
            </g>

            {labelsFit &&
              ends.map((e) => (
                <text key={e.lift.id} x={innerW + 8} y={e.y} dy="0.32em" className={styles.endLabel}>
                  {compact || lifts.length === 1 ? formatWeight(e.kg, unit, { suffix: false }) : `${e.lift.label} ${formatWeight(e.kg, unit, { suffix: false })}`}
                </text>
              ))}

            {activeDate && (
              <line x1={activeX} x2={activeX} y1={-MARGIN.top} y2={innerH} stroke="var(--chart-axis)" strokeWidth={1} shapeRendering="crispEdges" />
            )}

            <AxisLeft
              scale={y}
              numTicks={5}
              hideAxisLine
              hideTicks
              tickFormat={(v) => Number(v).toLocaleString("en-GB")}
              tickLabelProps={{ className: styles.tick, textAnchor: "end", dx: -6, dy: "0.32em" }}
            />
            <AxisBottom
              top={innerH}
              scale={x}
              numTicks={Math.max(2, Math.floor(innerW / 90))}
              stroke="var(--chart-grid)"
              hideTicks
              tickFormat={(v) => {
                const [d0, d1] = x.domain();
                return (+d1! - +d0! < DAY_TICKS_UNDER_MS ? AXIS_DAY_FMT : AXIS_FMT).format(v as Date);
              }}
              tickLabelProps={{ className: styles.tick, textAnchor: "middle", dy: 4 }}
            />

            {/* Hit target: the whole plot, so readers aim at a date, not a 2px line. */}
            <rect
              width={innerW}
              height={innerH}
              fill="transparent"
              tabIndex={0}
              aria-label="Chart: use left and right arrow keys to move between training days"
              className={styles.hit}
              onPointerMove={(e) => {
                const p = localPoint(e);
                if (p) setActive(nearestIndex(p.x - MARGIN.left));
              }}
              onPointerLeave={() => setActive(null)}
              onFocus={() => setActive((a) => a ?? stops.length - 1)}
              onBlur={() => setActive(null)}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") setActive((a) => Math.max(0, (a ?? stops.length) - 1));
                else if (e.key === "ArrowRight") setActive((a) => Math.min(stops.length - 1, (a ?? -1) + 1));
                else return;
                e.preventDefault();
              }}
            />
          </Group>
        </svg>

      </div>

      <details className={styles.table}>
        <summary>Show data table</summary>
        <div className={styles.tableScroll}>
          <table>
            <caption>
              {actual
                ? `Heaviest single to date, on each day a single was lifted (${unit}). That day's single in brackets.`
                : `Best estimated 1RM over the previous ${windowLabel}, on each day the lift was trained (${unit}). Actual singles in brackets.`}
            </caption>
            <thead>
              <tr>
                <th scope="col">Date</th>
                {lifts.map((l) => (
                  <th key={l.id} scope="col">{l.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...stops]
                .filter((date) => singlesByDate.has(date) || lifts.some((l) => (series[l.id] ?? []).some((p) => p.date === date)))
                .reverse()
                .map((date) => (
                <tr key={date}>
                  <th scope="row">{formatDate(date)}</th>
                  {lifts.map((l) => {
                    const p = (series[l.id] ?? []).find((q) => q.date === date);
                    const single = singlesByDate.get(date)?.find((s) => s.lift === l.id);
                    return (
                      <td key={l.id}>
                        {p ? formatWeight(p.kg, unit, { suffix: false }) : ""}
                        {single && ` (${formatWeight(single.weightKg, unit, { suffix: false })})`}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
