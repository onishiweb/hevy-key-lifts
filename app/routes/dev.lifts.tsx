import { and, count, desc, eq, max } from "drizzle-orm";
import { db } from "~/db/client.server";
import { exerciseMapping, sets, users } from "~/db/schema";
import { LIFTS, powerlifting, type Lift } from "~/disciplines/powerlifting";
import { classifyExercise, type MappingOverride } from "~/domain/classifier";
import { bestSinglePerLift, dailyBests, dailySingles, withRunningPr } from "~/domain/history";
import { getUserId } from "~/lib/session.server";
import type { Route } from "./+types/dev.lifts";

// DEV ONLY: dump the S/B/D e1RM history and exercise classification as tables
// (the week 1 acceptance check). 404s in production builds.

export function meta() {
  return [{ title: "Dev · Lift history" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  if (!import.meta.env.DEV) throw new Response("Not found", { status: 404 });

  let userId = await getUserId(request);
  if (!userId) {
    const [latest] = await db.select({ id: users.id }).from(users).orderBy(desc(users.createdAt)).limit(1);
    userId = latest?.id ?? null;
  }
  if (!userId) throw new Response("No local user. Connect Hevy first.", { status: 401 });

  const [logged, mappings, templates] = await Promise.all([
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
    db
      .select({
        id: sets.exerciseTemplateId,
        title: max(sets.exerciseTitle),
        sets: count(),
        last: max(sets.performedAt),
      })
      .from(sets)
      .where(eq(sets.userId, userId))
      .groupBy(sets.exerciseTemplateId),
  ]);

  const overrides = new Map<string, MappingOverride<Lift>>(
    mappings.map((m) => [m.exerciseTemplateId, { lift: m.lift, kind: m.kind }]),
  );
  const rows = withRunningPr(dailyBests(logged, powerlifting, overrides));

  const classified = templates
    .map((t) => ({
      ...t,
      last: t.last?.toISOString().slice(0, 10) ?? "",
      ...classifyExercise({ templateId: t.id, title: t.title ?? "" }, powerlifting, overrides),
    }))
    .sort((a, b) => (a.lift ?? "zz").localeCompare(b.lift ?? "zz") || a.kind.localeCompare(b.kind) || b.sets - a.sets);

  return {
    setCount: logged.length,
    singles: bestSinglePerLift(dailySingles(logged, powerlifting, overrides)),
    competition: Object.fromEntries(
      LIFTS.map((lift) => [lift, rows.filter((r) => r.lift === lift && r.kind === "competition")]),
    ) as Record<Lift, typeof rows>,
    variations: rows.filter((r) => r.kind === "variation"),
    classified,
  };
}

const kg = (n: number) => (Math.round(n * 2) / 2).toFixed(1);
const fmtSet = (r: { weightKg: number; reps: number; rpe: number | null }) =>
  `${r.weightKg} × ${r.reps}${r.rpe !== null ? ` @${r.rpe}` : ""}`;

const cell: React.CSSProperties = { padding: "2px 10px", borderBottom: "1px solid var(--border)", textAlign: "left", whiteSpace: "nowrap" };

export default function DevLifts({ loaderData }: Route.ComponentProps) {
  const { competition, variations, classified, setCount, singles } = loaderData;
  return (
    <main style={{ padding: "var(--space-6) var(--space-4)", fontSize: 14 }}>
      <h1>Lift history (dev)</h1>
      <p>
        {setCount} sets. e1RM: RPE chart when RPE is logged, an <em>actual</em> single when 1 rep without RPE,
        otherwise Epley. Warmups, dropsets and sets over 10 reps are ignored. ★ = PR on that day.
      </p>

      <h2>Competition lifts: best achieved vs best estimated</h2>
      <table style={{ borderCollapse: "collapse" }}>
        <thead>
          <tr>{["Lift", "Best single", "Date", "Best e1RM", "Date", "From set", "Method", "Days logged"].map((h) => <th key={h} style={cell}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {LIFTS.map((lift) => {
            const series = competition[lift];
            const top = series.reduce<(typeof series)[number] | null>((a, r) => (!a || r.e1rmKg > a.e1rmKg ? r : a), null);
            return (
              <tr key={lift}>
                <td style={cell}>{lift}</td>
                <td style={{ ...cell, fontWeight: 700 }}>
                  {singles[lift] ? `${kg(singles[lift].weightKg)}${singles[lift].rpe !== null ? ` @${singles[lift].rpe}` : ""}` : "—"}
                </td>
                <td style={cell}>{singles[lift]?.date ?? ""}</td>
                <td style={cell}>{top ? kg(top.e1rmKg) : "—"}</td>
                <td style={cell}>{top?.date ?? ""}</td>
                <td style={cell}>{top ? `${fmtSet(top)} (${top.exerciseTitle})` : ""}</td>
                <td style={cell}>{top?.method ?? ""}</td>
                <td style={cell}>{series.length}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <div style={{ display: "flex", gap: "var(--space-8)", flexWrap: "wrap", alignItems: "flex-start" }}>
        {LIFTS.map((lift) => (
          <section key={lift}>
            <h2 style={{ textTransform: "capitalize" }}>{lift}</h2>
            <table style={{ borderCollapse: "collapse" }}>
              <thead>
                <tr>{["Date", "e1RM", "Set", "Method", ""].map((h, i) => <th key={i} style={cell}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {[...competition[lift]].reverse().map((r) => (
                  <tr key={r.date}>
                    <td style={cell}>{r.date}</td>
                    <td style={{ ...cell, fontWeight: r.isPr ? 700 : 400 }}>{kg(r.e1rmKg)}</td>
                    <td style={cell}>{fmtSet(r)}</td>
                    <td style={cell}>{r.method}</td>
                    <td style={cell}>{r.isPr ? "★" : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>

      <h2>Variations ({variations.length} days)</h2>
      <table style={{ borderCollapse: "collapse" }}>
        <thead>
          <tr>{["Date", "Lift", "Exercise", "e1RM", "Set", "Method"].map((h) => <th key={h} style={cell}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {[...variations].reverse().map((r) => (
            <tr key={`${r.date}${r.exerciseTemplateId}`}>
              <td style={cell}>{r.date}</td>
              <td style={cell}>{r.lift}</td>
              <td style={cell}>{r.exerciseTitle}</td>
              <td style={cell}>{kg(r.e1rmKg)}</td>
              <td style={cell}>{fmtSet(r)}</td>
              <td style={cell}>{r.method}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Exercise classification</h2>
      <table style={{ borderCollapse: "collapse" }}>
        <thead>
          <tr>{["Lift", "Kind", "Source", "Exercise", "Template", "Sets", "Last used"].map((h) => <th key={h} style={cell}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {classified.map((t) => (
            <tr key={t.id} style={{ opacity: t.lift ? 1 : 0.55 }}>
              <td style={cell}>{t.lift ?? "—"}</td>
              <td style={cell}>{t.kind}</td>
              <td style={cell}>{t.source}</td>
              <td style={cell}>{t.title}</td>
              <td style={{ ...cell, fontFamily: "var(--font-mono)" }}>{t.id.slice(0, 8)}</td>
              <td style={cell}>{t.sets}</td>
              <td style={cell}>{t.last}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
