import { AxisBottom, AxisLeft } from "@visx/axis";
import { curveStepAfter } from "@visx/curve";
import { localPoint } from "@visx/event";
import { Group } from "@visx/group";
import { scaleLinear, scaleUtc } from "@visx/scale";
import { LinePath } from "@visx/shape";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatDate, formatWeight, toUnit, type Unit } from "~/lib/format";
import styles from "./LiftTrendChart.module.css";

export type ChartLift = { id: string; label: string; color: string };
export type ChartPoint = { date: string; values: Record<string, number | null> };
export type ChartSingle = { date: string; lift: string; weightKg: number; rpe: number | null };

type Props = {
  lifts: readonly ChartLift[];
  /** Rolling-window best e1RM per lift on each training day (kg). */
  trend: readonly ChartPoint[];
  /** Heaviest actual single per lift per day (kg). */
  singles: readonly ChartSingle[];
  unit: Unit;
  windowLabel: string;
};

const HEIGHT = 300;
const MARGIN = { top: 16, right: 88, bottom: 32, left: 48 };
const LABEL_MIN_GAP = 16;

const toTime = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const AXIS_FMT = new Intl.DateTimeFormat("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });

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

export function LiftTrendChart({ lifts, trend, singles, unit, windowLabel }: Props) {
  const [wrapRef, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const innerW = Math.max(0, width - MARGIN.left - MARGIN.right);
  const innerH = HEIGHT - MARGIN.top - MARGIN.bottom;

  const { x, y } = useMemo(() => {
    const times = trend.map((p) => toTime(p.date));
    const values = [
      ...trend.flatMap((p) => lifts.map((l) => p.values[l.id]).filter((v): v is number => v !== null)),
      ...singles.map((s) => s.weightKg),
    ].map((kg) => toUnit(kg, unit));
    const lo = values.length ? Math.min(...values) : 0;
    const hi = values.length ? Math.max(...values) : 100;
    const pad = Math.max(5, (hi - lo) * 0.08);
    return {
      x: scaleUtc({ domain: [Math.min(...times), Math.max(...times)], range: [0, innerW] }),
      y: scaleLinear({ domain: [Math.max(0, lo - pad), hi + pad], range: [innerH, 0], nice: true }),
    };
  }, [trend, singles, lifts, unit, innerW, innerH]);

  const singlesByDate = useMemo(() => {
    const m = new Map<string, ChartSingle[]>();
    for (const s of singles) m.set(s.date, [...(m.get(s.date) ?? []), s]);
    return m;
  }, [singles]);

  if (trend.length === 0) {
    return <p className={styles.empty}>No competition squat, bench or deadlift sets in this range.</p>;
  }

  // Direct end labels: one per lift at its last value, hidden if any two collide
  // (the legend and tooltip carry identity then; labels are never stacked).
  const ends = lifts
    .map((l) => {
      const last = [...trend].reverse().find((p) => p.values[l.id] !== null);
      return last ? { lift: l, y: y(toUnit(last.values[l.id]!, unit)), kg: last.values[l.id]! } : null;
    })
    .filter((e) => e !== null);
  const sortedYs = ends.map((e) => e.y).sort((a, b) => a - b);
  const labelsFit = sortedYs.every((v, i) => i === 0 || v - sortedYs[i - 1]! >= LABEL_MIN_GAP);

  const point = active !== null ? trend[active] : null;
  const pointX = point ? x(toTime(point.date)) : 0;

  function nearestIndex(px: number) {
    const t = x.invert(px).getTime();
    let best = 0;
    for (let i = 1; i < trend.length; i++) {
      if (Math.abs(toTime(trend[i]!.date) - t) < Math.abs(toTime(trend[best]!.date) - t)) best = i;
    }
    return best;
  }

  return (
    <div className={styles.wrap} ref={wrapRef}>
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
        <li className={styles.legendNote}>Lines: best e1RM over the previous {windowLabel} (estimated)</li>
      </ul>

      <div className={styles.plot}>
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={`Estimated one-rep max over time for ${lifts.map((l) => l.label).join(", ")}, in ${unit}. A data table follows.`}
        >
          <Group left={MARGIN.left} top={MARGIN.top}>
            {y.ticks(5).map((t) => (
              <line key={t} x1={0} x2={innerW} y1={y(t)} y2={y(t)} stroke="var(--chart-grid)" strokeWidth={1} shapeRendering="crispEdges" />
            ))}

            {lifts.map((l) => (
              <LinePath
                key={l.id}
                data={trend as ChartPoint[]}
                x={(p) => x(toTime(p.date))}
                y={(p) => y(toUnit(p.values[l.id] ?? 0, unit))}
                defined={(p) => p.values[l.id] !== null}
                curve={curveStepAfter}
                stroke={l.color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}

            {singles.map((s) => {
              const lift = lifts.find((l) => l.id === s.lift);
              if (!lift) return null;
              return (
                <circle
                  key={`${s.date}${s.lift}`}
                  cx={x(toTime(s.date))}
                  cy={y(toUnit(s.weightKg, unit))}
                  r={4.5}
                  fill={lift.color}
                  stroke="var(--surface)"
                  strokeWidth={2}
                />
              );
            })}

            {labelsFit &&
              ends.map((e) => (
                <text key={e.lift.id} x={innerW + 8} y={e.y} dy="0.32em" className={styles.endLabel}>
                  {e.lift.label} {formatWeight(e.kg, unit, { suffix: false })}
                </text>
              ))}

            {point && (
              <line x1={pointX} x2={pointX} y1={0} y2={innerH} stroke="var(--chart-axis)" strokeWidth={1} shapeRendering="crispEdges" />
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
              tickFormat={(v) => AXIS_FMT.format(v as Date)}
              tickLabelProps={{ className: styles.tick, textAnchor: "middle", dy: 4 }}
            />

            {/* Hit target: the whole plot, so readers aim at a date, not a 2px line. */}
            <rect
              width={innerW}
              height={innerH}
              fill="transparent"
              tabIndex={0}
              aria-label="Chart: use left and right arrow keys to move between dates"
              className={styles.hit}
              onPointerMove={(e) => {
                const p = localPoint(e);
                if (p) setActive(nearestIndex(p.x - MARGIN.left));
              }}
              onPointerLeave={() => setActive(null)}
              onFocus={() => setActive((a) => a ?? trend.length - 1)}
              onBlur={() => setActive(null)}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") setActive((a) => Math.max(0, (a ?? trend.length) - 1));
                else if (e.key === "ArrowRight") setActive((a) => Math.min(trend.length - 1, (a ?? -1) + 1));
                else return;
                e.preventDefault();
              }}
            />
          </Group>
        </svg>

        {point && (
          <div
            className={styles.tooltip}
            role="status"
            style={{
              left: Math.min(MARGIN.left + pointX + 12, width - 200),
              top: MARGIN.top,
            }}
          >
            <div className={styles.tooltipDate}>{formatDate(point.date)}</div>
            {lifts.map((l) => {
              const v = point.values[l.id];
              const single = singlesByDate.get(point.date)?.find((s) => s.lift === l.id);
              return (
                <div key={l.id} className={styles.tooltipRow}>
                  <svg width="12" height="8" aria-hidden="true">
                    <line x1="0" x2="12" y1="4" y2="4" stroke={l.color} strokeWidth="2" strokeLinecap="round" />
                  </svg>
                  <strong>{v === null ? "—" : formatWeight(v, unit)}</strong>
                  <span className={styles.tooltipName}>
                    {l.label}
                    {single && ` · single ${formatWeight(single.weightKg, unit)}${single.rpe !== null ? ` @${single.rpe}` : ""}`}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <details className={styles.table}>
        <summary>Show data table</summary>
        <div className={styles.tableScroll}>
          <table>
            <caption>
              Best estimated 1RM over the previous {windowLabel}, per training day ({unit}). Actual singles in brackets.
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
              {[...trend].reverse().map((p) => (
                <tr key={p.date}>
                  <th scope="row">{formatDate(p.date)}</th>
                  {lifts.map((l) => {
                    const v = p.values[l.id];
                    const single = singlesByDate.get(p.date)?.find((s) => s.lift === l.id);
                    return (
                      <td key={l.id}>
                        {v === null ? "—" : formatWeight(v, unit, { suffix: false })}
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
