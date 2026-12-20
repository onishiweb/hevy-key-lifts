import { data, Form, Link, redirect, useNavigation, useSubmit } from "react-router";
import { Delta } from "~/components/Delta";
import { Logo } from "~/components/Logo";
import { ThemeToggle } from "~/components/ThemeToggle";
import { LIFTS, powerlifting, type Lift } from "~/disciplines/powerlifting";
import { blockStats, decodeReason, type BlockLiftStats, type BlockReason } from "~/domain/blocks";
import { utcDay } from "~/domain/history";
import { ensureBlocks, mergeIntoPrevious, renameBlock, resuggestBlocks, splitBlock } from "~/lib/blocks.server";
import { formatDate, formatSet, formatWeight, type Unit } from "~/lib/format";
import { loadLiftData } from "~/lib/lift-data.server";
import { requireUserId } from "~/lib/session.server";
import type { Route } from "./+types/blocks";
import styles from "./blocks.module.css";

export function meta() {
  return [{ title: "Blocks · Key Lifts" }];
}

const LIFT_META: Record<Lift, { label: string; color: string }> = {
  squat: { label: "Squat", color: "var(--lift-squat)" },
  bench: { label: "Bench", color: "var(--lift-bench)" },
  deadlift: { label: "Deadlift", color: "var(--lift-deadlift)" },
};

const DAY_MS = 86_400_000;

export async function loader({ request }: Route.LoaderArgs) {
  const userId = await requireUserId(request);
  const { user, logged, overrides, daily, today } = await loadLiftData(userId);
  const stored = await ensureBlocks(userId);

  const trainingDates = [...new Set(logged.map((s) => utcDay(s.performedAt)))].sort();

  const blocks = stored.map((b, i) => {
    const end = b.endDate ?? today;
    const dates = trainingDates.filter((d) => d >= b.startDate && d <= end);
    return {
      id: b.id,
      label: b.name ?? `Block ${i + 1}`,
      named: b.name !== null,
      startDate: b.startDate,
      endDate: b.endDate,
      weeks: Math.max(1, Math.round((Date.parse(end) - Date.parse(b.startDate)) / DAY_MS / 7)),
      sessions: dates.length,
      splitDates: dates.slice(1),
      edited: b.source === "user",
      reason: decodeReason(b.reason),
      stats: blockStats(b, logged, daily, powerlifting, today, overrides),
    };
  });

  const url = new URL(request.url);
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const b = byId.get(url.searchParams.get("b") ?? "") ?? blocks.at(-1) ?? null;
  const a = byId.get(url.searchParams.get("a") ?? "") ?? (b ? blocks[blocks.indexOf(b) - 1] ?? null : null);

  return {
    unit: user.unitPref,
    blocks: [...blocks].reverse(),
    compare: { a: a?.id ?? null, b: b?.id ?? null },
  };
}

export async function action({ request }: Route.ActionArgs) {
  const userId = await requireUserId(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const id = String(form.get("id") ?? "");

  if (intent === "rename") await renameBlock(userId, id, String(form.get("name") ?? ""));
  else if (intent === "merge") {
    if (!(await mergeIntoPrevious(userId, id))) return data({ error: "The first block can't be merged." }, { status: 400 });
  } else if (intent === "split") {
    if (!(await splitBlock(userId, id, String(form.get("date") ?? "")))) {
      return data({ error: "Pick a session date inside the block." }, { status: 400 });
    }
  } else if (intent === "resuggest") await resuggestBlocks(userId);
  else return data({ error: "Unknown action." }, { status: 400 });

  const back = new URL(request.url);
  return redirect(`/blocks${back.search}`);
}

const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);

function reasonText(r: BlockReason | null) {
  if (!r) return null;
  if (r.kind === "gap") return `after ${r.restDays} rest days`;
  if (r.kind === "routines") return "new routines";
  return "first workout";
}

function dateRange(b: { startDate: string; endDate: string | null }) {
  return `${formatDate(b.startDate)} – ${b.endDate ? formatDate(b.endDate) : "now"}`;
}

type BlockView = Route.ComponentProps["loaderData"]["blocks"][number];

export default function Blocks({ loaderData: d, actionData }: Route.ComponentProps) {
  const submit = useSubmit();
  const navigation = useNavigation();
  const a = d.blocks.find((b) => b.id === d.compare.a) ?? null;
  const b = d.blocks.find((x) => x.id === d.compare.b) ?? null;
  const chronological = [...d.blocks].reverse();

  return (
    <main className={styles.main}>
      <div className={styles.topbar}>
      <nav className={styles.crumbs} aria-label="Breadcrumb">
        <Link to="/dashboard" className={styles.brand}>
          <Logo height={22} />
          Key Lifts
        </Link>
        <span aria-hidden="true" className={styles.muted}>/</span>
        <span aria-current="page">Blocks</span>
      </nav>
        <ThemeToggle />
      </div>

      <header>
        <h1 className={styles.title}>Training blocks</h1>
        <p className={styles.muted}>
          Suggested from your Hevy history: a new block after 7+ rest days, or when you switch to a different set of
          routines. Rename, split or merge them; your edits are kept.
        </p>
      </header>

      {actionData && "error" in actionData && (
        <p role="alert" className={styles.error}>
          {actionData.error}
        </p>
      )}

      {a && b ? (
        <section className={styles.card} aria-labelledby="compare-heading">
          <h2 id="compare-heading" className={styles.sectionTitle}>Compare</h2>
          <Form method="get" className={styles.compareForm} onChange={(e) => submit(e.currentTarget, { preventScrollReset: true })}>
            <BlockSelect name="a" label="Block A" value={a.id} blocks={chronological} />
            <span className={styles.muted}>vs</span>
            <BlockSelect name="b" label="Block B" value={b.id} blocks={chronological} />
            <noscript>
              <button type="submit">Compare</button>
            </noscript>
          </Form>
          <CompareTable a={a} b={b} unit={d.unit} />
        </section>
      ) : (
        <p className={styles.muted}>You'll be able to compare blocks once you have two.</p>
      )}

      <section aria-labelledby="list-heading">
        <div className={styles.listHeader}>
          <h2 id="list-heading" className={styles.sectionTitle}>All blocks ({d.blocks.length})</h2>
          <Form method="post">
            <input type="hidden" name="intent" value="resuggest" />
            <button type="submit" className={styles.secondary} disabled={navigation.state !== "idle"}>
              Re-suggest unedited blocks
            </button>
          </Form>
        </div>
        <ol className={styles.list} reversed>
          {d.blocks.map((block, i) => (
            <BlockRow key={block.id} block={block} unit={d.unit} isFirst={i === d.blocks.length - 1} />
          ))}
        </ol>
      </section>
    </main>
  );
}

function BlockSelect({ name, label, value, blocks }: { name: string; label: string; value: string; blocks: BlockView[] }) {
  return (
    <label className={styles.selectLabel}>
      <span className={styles.visuallyHidden}>{label}</span>
      <select name={name} defaultValue={value} className={styles.select}>
        {blocks.map((b) => (
          <option key={b.id} value={b.id}>
            {b.label} · {dateRange(b)}
          </option>
        ))}
      </select>
    </label>
  );
}

function CompareTable({ a, b, unit }: { a: BlockView; b: BlockView; unit: Unit }) {
  type Row = {
    label: string;
    get: (s: BlockLiftStats) => number | null;
    fmt: (v: number) => React.ReactNode;
    delta?: (d: number) => React.ReactNode;
  };
  const w = (v: number) => formatWeight(v, unit);
  const rows: Row[] = [
    { label: "Max going in", get: (s) => s.startKg, fmt: w, delta: (x) => <Delta kg={x} unit={unit} /> },
    { label: "Best in block", get: (s) => s.bestKg, fmt: w, delta: (x) => <Delta kg={x} unit={unit} /> },
    { label: "Change in block", get: (s) => s.changeKg, fmt: (v) => <Delta kg={v} unit={unit} /> },
    { label: "Avg intensity", get: (s) => s.avgIntensity, fmt: (v) => pct(v), delta: (x) => `${x >= 0 ? "+" : "−"}${Math.abs(Math.round(x * 100))} pts` },
    { label: "Hard sets", get: (s) => s.hardSets, fmt: (v) => String(v), delta: (x) => `${x >= 0 ? "+" : "−"}${Math.abs(x)}` },
    { label: "Working sets", get: (s) => s.workingSets, fmt: (v) => String(v), delta: (x) => `${x >= 0 ? "+" : "−"}${Math.abs(x)}` },
    { label: "Tonnage", get: (s) => s.tonnageKg, fmt: w, delta: (x) => <Delta kg={x} unit={unit} upIsGood={null} /> },
    { label: "Sessions", get: (s) => s.sessions, fmt: (v) => String(v), delta: (x) => `${x >= 0 ? "+" : "−"}${Math.abs(x)}` },
  ];

  return (
    <div className={styles.tableScroll}>
      <table className={styles.compare}>
        <thead>
          <tr>
            <th scope="col"><span className={styles.visuallyHidden}>Metric</span></th>
            <th scope="col">
              {a.label}
              <span className={styles.colSub}>{dateRange(a)} · {a.weeks} wk</span>
            </th>
            <th scope="col">
              {b.label}
              <span className={styles.colSub}>{dateRange(b)} · {b.weeks} wk</span>
            </th>
            <th scope="col">B vs A</th>
          </tr>
        </thead>
        {LIFTS.map((lift) => (
          <tbody key={lift}>
            <tr className={styles.liftRow}>
              <th scope="colgroup" colSpan={4}>
                <svg width="16" height="8" aria-hidden="true">
                  <line x1="0" x2="16" y1="4" y2="4" stroke={LIFT_META[lift].color} strokeWidth="2" strokeLinecap="round" />
                </svg>
                {LIFT_META[lift].label}
              </th>
            </tr>
            {rows.map((row) => {
              const va = row.get(a.stats[lift]);
              const vb = row.get(b.stats[lift]);
              return (
                <tr key={row.label}>
                  <th scope="row">{row.label}</th>
                  <td>{va === null ? "—" : row.fmt(va)}</td>
                  <td>{vb === null ? "—" : row.fmt(vb)}</td>
                  <td className={styles.muted}>{row.delta && va !== null && vb !== null ? row.delta(vb - va) : ""}</td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
      <p className={styles.footnote}>
        Max going in: best e1RM in the 8 weeks before the block. Best in block: the highest e1RM during the block (so a
        deload at the end doesn't hide it). Intensity: working sets as a % of the max going in. Hard sets: RPE 7+ or, without RPE, estimated within 4 reps of failure.
        Competition lifts only.
      </p>
    </div>
  );
}

function BlockRow({ block, unit, isFirst }: { block: BlockView; unit: Unit; isFirst: boolean }) {
  const reason = reasonText(block.reason);
  return (
    <li className={styles.block}>
      <div className={styles.blockHead}>
        <h3 className={styles.blockTitle}>{block.label}</h3>
        <span className={styles.muted}>
          {dateRange(block)} · {block.weeks} wk · {block.sessions} sessions
        </span>
        <span className={styles.badge}>{block.edited ? "Edited" : `Suggested${reason ? `: ${reason}` : ""}`}</span>
      </div>

      <ul className={styles.liftChanges}>
        {LIFTS.map((lift) => {
          const s = block.stats[lift];
          return (
            <li key={lift}>
              <svg width="12" height="8" aria-hidden="true">
                <line x1="0" x2="12" y1="4" y2="4" stroke={LIFT_META[lift].color} strokeWidth="2" strokeLinecap="round" />
              </svg>
              <span className={styles.liftName}>{LIFT_META[lift].label}</span>
              {s.sessions === 0 ? (
                <span className={styles.muted}>not trained</span>
              ) : (
                <>
                  <span>
                    {s.startKg !== null ? formatWeight(s.startKg, unit, { suffix: false }) : "—"} →{" "}
                    <strong>{s.bestKg !== null ? formatWeight(s.bestKg, unit) : "—"}</strong>
                  </span>
                  {s.changeKg !== null && <Delta kg={s.changeKg} unit={unit} />}
                  {s.top && (
                    <span className={styles.muted}>
                      best {formatSet(s.top, unit)} · {s.hardSets} hard sets
                    </span>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>

      <details className={styles.edit}>
        <summary>Edit</summary>
        <div className={styles.editForms}>
          <Form method="post" className={styles.inline}>
            <input type="hidden" name="intent" value="rename" />
            <input type="hidden" name="id" value={block.id} />
            <label>
              <span className={styles.visuallyHidden}>Block name</span>
              <input
                name="name"
                defaultValue={block.named ? block.label : ""}
                placeholder={block.label}
                maxLength={60}
                className={styles.input}
              />
            </label>
            <button type="submit" className={styles.secondary}>Rename</button>
          </Form>

          {block.splitDates.length > 0 && (
            <Form method="post" className={styles.inline}>
              <input type="hidden" name="intent" value="split" />
              <input type="hidden" name="id" value={block.id} />
              <label>
                <span className={styles.visuallyHidden}>Start a new block on</span>
                <select name="date" className={styles.select} defaultValue={block.splitDates[Math.floor(block.splitDates.length / 2)]}>
                  {block.splitDates.map((date) => (
                    <option key={date} value={date}>
                      {formatDate(date)}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" className={styles.secondary}>Split here</button>
            </Form>
          )}

          {!isFirst && (
            <Form method="post" className={styles.inline}>
              <input type="hidden" name="intent" value="merge" />
              <input type="hidden" name="id" value={block.id} />
              <button type="submit" className={styles.secondary}>Merge into previous block</button>
            </Form>
          )}
        </div>
      </details>
    </li>
  );
}
