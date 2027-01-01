import { and, desc, eq, sql } from "drizzle-orm";
import { useMemo, useState } from "react";
import { data, Form, Link, useFetcher, useNavigation, useRouteLoaderData } from "react-router";
import { applyTheme } from "~/components/ThemeToggle";
import { db } from "~/db/client.server";
import { bodyweights, exerciseMapping, users } from "~/db/schema";
import { LIFTS, powerlifting, type Lift } from "~/disciplines/powerlifting";
import { classifyExercise, isStockTemplateId } from "~/domain/classifier";
import { dayIn } from "~/domain/history";
import { formatDate, formatWeight } from "~/lib/format";
import { loadLiftData } from "~/lib/lift-data.server";
import { choiceOptions, decodeChoice, encodeChoice } from "~/lib/mapping";
import { parseBodyweight } from "~/lib/onboarding";
import { requireUserId } from "~/lib/session.server";
import { isValidTimeZone, userTimeZone } from "~/lib/time-zone";
import { isTheme, THEMES, type Theme } from "~/lib/theme";
import type { loader as rootLoader } from "~/root";
import type { Route } from "./+types/settings";
import styles from "./settings.module.css";

export function meta() {
  return [{ title: "Settings · Key Lifts" }];
}

const LIFT_LABEL: Record<Lift, string> = { squat: "Squat", bench: "Bench", deadlift: "Deadlift" };
const OPTIONS = choiceOptions(LIFTS, (l) => LIFT_LABEL[l]);

export async function loader({ request }: Route.LoaderArgs) {
  const userId = await requireUserId(request);
  const { user, logged, overrides } = await loadLiftData(userId);
  const [latestBw] = await db
    .select({ date: bodyweights.date, kg: bodyweights.kg, source: bodyweights.source })
    .from(bodyweights)
    .where(eq(bodyweights.userId, userId))
    .orderBy(desc(bodyweights.date))
    .limit(1);

  const byTemplate = new Map<string, { id: string; title: string; sets: number; last: string }>();
  for (const s of logged) {
    const day = s.day;
    const e = byTemplate.get(s.exerciseTemplateId);
    if (!e) byTemplate.set(s.exerciseTemplateId, { id: s.exerciseTemplateId, title: s.exerciseTitle, sets: 1, last: day });
    else {
      e.sets += 1;
      if (day >= e.last) {
        e.last = day;
        e.title = s.exerciseTitle;
      }
    }
  }

  const exercises = [...byTemplate.values()]
    .map((e) => {
      const effective = classifyExercise({ templateId: e.id, title: e.title }, powerlifting, overrides);
      const automatic = classifyExercise({ templateId: e.id, title: e.title }, powerlifting);
      return {
        ...e,
        custom: !isStockTemplateId(e.id),
        choice: encodeChoice(effective),
        source: effective.source,
        automatic: encodeChoice(automatic),
        automaticSource: automatic.source,
      };
    })
    .sort((a, b) => b.sets - a.sets || a.title.localeCompare(b.title));

  return {
    profile: { unit: user.unitPref, sex: user.sex, equipment: user.equipment, score: user.scorePref, timeZone: user.timeZone },
    timeZones: Intl.supportedValuesOf("timeZone"),
    bodyweight: latestBw ?? null,
    exercises,
  };
}

export async function action({ request }: Route.ActionArgs) {
  const userId = await requireUserId(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");

  if (intent === "map" || intent === "unmap") {
    const templateId = String(form.get("templateId") ?? "");
    if (!/^[\w-]{1,64}$/.test(templateId)) return data({ ok: false, error: "Unknown exercise." }, { status: 400 });
    if (intent === "unmap") {
      await db
        .delete(exerciseMapping)
        .where(and(eq(exerciseMapping.userId, userId), eq(exerciseMapping.exerciseTemplateId, templateId)));
      return { ok: true };
    }
    const choice = decodeChoice(String(form.get("choice") ?? ""), LIFTS);
    if (!choice) return data({ ok: false, error: "Unknown choice." }, { status: 400 });
    await db
      .insert(exerciseMapping)
      .values({ userId, exerciseTemplateId: templateId, lift: choice.lift, kind: choice.kind, source: "user" })
      .onConflictDoUpdate({
        target: [exerciseMapping.userId, exerciseMapping.exerciseTemplateId],
        set: { lift: choice.lift, kind: choice.kind, source: "user" },
      });
    return { ok: true };
  }

  if (intent === "profile") {
    const unit = form.get("unit");
    const sex = form.get("sex");
    const equipment = form.get("equipment");
    const score = form.get("score");
    const timeZone = form.get("timeZone");
    if (
      (unit !== "kg" && unit !== "lb") ||
      (sex !== "m" && sex !== "f" && sex !== "unspecified") ||
      (equipment !== "raw" && equipment !== "equipped") ||
      (score !== "gl" && score !== "dots") ||
      (timeZone !== "" && !isValidTimeZone(timeZone))
    ) {
      return data({ ok: false, section: "profile", error: "Choose an option for each setting." }, { status: 400 });
    }
    await db
      .update(users)
      .set({ unitPref: unit, sex: sex === "unspecified" ? null : sex, equipment, scorePref: score, timeZone: timeZone || null })
      .where(eq(users.id, userId));
    return { ok: true, section: "profile", saved: "Saved." };
  }

  if (intent === "bodyweight") {
    const [user] = await db.select({ unit: users.unitPref, timeZone: users.timeZone }).from(users).where(eq(users.id, userId));
    const parsed = parseBodyweight(form.get("bodyweight"), user?.unit ?? "kg");
    if ("error" in parsed || parsed.kg === null) {
      return data(
        { ok: false, section: "bodyweight", error: "error" in parsed ? parsed.error : "Enter your bodyweight." },
        { status: 400 },
      );
    }
    const today = dayIn(new Date(), userTimeZone({ timeZone: user?.timeZone ?? null }));
    await db
      .insert(bodyweights)
      .values({ userId, date: today, kg: parsed.kg, source: "manual" })
      .onConflictDoUpdate({
        target: [bodyweights.userId, bodyweights.date],
        set: { kg: parsed.kg, source: sql`'manual'` },
      });
    return { ok: true, section: "bodyweight", saved: "Bodyweight saved for today." };
  }

  return data({ ok: false, error: "Unknown action." }, { status: 400 });
}

type Exercise = Route.ComponentProps["loaderData"]["exercises"][number];

const SOURCE_LABEL: Record<string, string> = {
  user: "Your choice",
  stock: "Hevy exercise",
  name: "Matched by name",
  none: "Not matched",
};

export default function Settings({ loaderData: d, actionData }: Route.ComponentProps) {
  const navigation = useNavigation();
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const visible = useMemo(() => d.exercises.filter((e) => !q || e.title.toLowerCase().includes(q)), [d.exercises, q]);
  const counted = visible.filter((e) => e.choice !== "ignore");
  const ignored = visible.filter((e) => e.choice === "ignore");
  const unit = d.profile.unit;
  const msg = (section: string) =>
    actionData && "section" in actionData && actionData.section === section
      ? "error" in actionData
        ? { error: actionData.error as string }
        : { saved: (actionData as { saved?: string }).saved }
      : null;

  return (
    <main className={styles.main}>
      <h1 className={styles.title}>Settings</h1>

      <section id="mapping" className={styles.card} aria-labelledby="mapping-heading">
        <h2 id="mapping-heading" className={styles.sectionTitle}>Exercise mapping</h2>
        <p className={styles.muted}>
          What each exercise you've logged counts as. Only competition lifts set your maxes and total; variations
          appear on each lift's page. Changes apply everywhere straight away.
        </p>
        <label className={styles.search}>
          <span className={styles.visuallyHidden}>Filter exercises</span>
          <input
            type="search"
            placeholder="Filter exercises"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={styles.input}
          />
        </label>

        <h3 className={styles.groupTitle}>Counted ({counted.length})</h3>
        <ExerciseTable exercises={counted} />

        <details className={styles.ignored} open={q.length > 0}>
          <summary>
            Not counted ({ignored.length}){" "}
            <span className={styles.muted}>— check here for custom exercises the name rules missed</span>
          </summary>
          <ExerciseTable exercises={ignored} />
        </details>
      </section>

      <section id="profile" className={styles.card} aria-labelledby="profile-heading">
        <h2 id="profile-heading" className={styles.sectionTitle}>Profile</h2>
        <Form method="post" className={styles.profile}>
          <input type="hidden" name="intent" value="profile" />
          <Radios
            name="unit"
            legend="Units"
            value={d.profile.unit}
            options={[["kg", "kg"], ["lb", "lb"]]}
            help="Everything is stored in kg; this only changes how weights are shown."
          />
          <Radios
            name="sex"
            legend="Category"
            value={d.profile.sex ?? "unspecified"}
            options={[["m", "Men's"], ["f", "Women's"], ["unspecified", "Prefer not to say"]]}
            help="Selects the men's or women's scoring formula. “Prefer not to say” hides points."
          />
          <Radios
            name="equipment"
            legend="Equipment"
            value={d.profile.equipment}
            options={[["raw", "Raw / classic"], ["equipped", "Equipped"]]}
            help="Selects classic or equipped GL coefficients."
          />
          <Radios
            name="score"
            legend="Score"
            value={d.profile.score}
            options={[["gl", "IPF GL points"], ["dots", "DOTS"]]}
            help="GL is the IPF's official score (it differs for raw and equipped). DOTS is common in other federations."
          />
          <div className={styles.fieldset}>
            <label htmlFor="tz-select" className={styles.legend}>
              Time zone
            </label>
            <select id="tz-select" name="timeZone" defaultValue={d.profile.timeZone ?? ""} className={styles.select}>
              <option value="">UTC (not set)</option>
              {d.timeZones.map((tz) => (
                <option key={tz} value={tz}>
                  {tz.replaceAll("_", " ")}
                </option>
              ))}
            </select>
            <p className={styles.help}>
              Sessions are dated on this zone's calendar, so an evening workout isn't counted on the next day.
              Detected from your browser the first time you used the app.
            </p>
          </div>
          <div className={styles.actions}>
            <button type="submit" className={styles.button} disabled={navigation.state !== "idle"}>
              Save profile
            </button>
            <Status msg={msg("profile")} />
          </div>
        </Form>

        <Form method="post" className={styles.bodyweight} id="bodyweight">
          <input type="hidden" name="intent" value="bodyweight" />
          <label className={styles.legend} htmlFor="bw-input">
            Bodyweight today
          </label>
          <p className={styles.help}>
            {d.bodyweight
              ? `Latest: ${formatWeight(d.bodyweight.kg, unit)} on ${formatDate(d.bodyweight.date)} (${d.bodyweight.source === "hevy" ? "from Hevy" : "entered here"}). `
              : "No bodyweight yet, so GL points are hidden. "}
            GL uses the entry nearest the date. Entries here are never overwritten by Hevy syncs.
          </p>
          <div className={styles.inputRow}>
            <input
              id="bw-input"
              name="bodyweight"
              inputMode="decimal"
              autoComplete="off"
              className={styles.input}
              aria-invalid={msg("bodyweight")?.error ? true : undefined}
              aria-describedby={msg("bodyweight")?.error ? "bw-status" : undefined}
            />
            <span className={styles.muted}>{unit}</span>
            <button type="submit" className={styles.secondary} disabled={navigation.state !== "idle"}>
              Save
            </button>
            <Status msg={msg("bodyweight")} id="bw-status" />
          </div>
        </Form>
      </section>

      <Appearance />

      <section id="account" className={styles.card} aria-labelledby="account-heading">
        <h2 id="account-heading" className={styles.sectionTitle}>Account</h2>
        <p>
          <Link to="/sync">Sync status and re-sync</Link>
        </p>
        <details className={styles.danger}>
          <summary>Disconnect Hevy and delete my data</summary>
          <p className={styles.muted}>
            This deletes everything Key Lifts stores about you: synced workouts, blocks, mappings, bodyweights and
            your connection. It can't be undone. To also revoke access on Hevy's side, remove Key Lifts from your
            Hevy account's connected apps.
          </p>
          <Form method="post" action="/auth/disconnect">
            <button type="submit" className={styles.destructive}>
              Delete my data and disconnect
            </button>
          </Form>
        </details>
      </section>
    </main>
  );
}

function ExerciseTable({ exercises }: { exercises: Exercise[] }) {
  if (exercises.length === 0) return <p className={styles.muted}>None.</p>;
  return (
    <div className={styles.tableScroll}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">Exercise</th>
            <th scope="col">Counts as</th>
            <th scope="col">Sets</th>
            <th scope="col">Last used</th>
          </tr>
        </thead>
        <tbody>
          {exercises.map((e) => (
            <ExerciseRow key={e.id} exercise={e} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ExerciseRow({ exercise: e }: { exercise: Exercise }) {
  const fetcher = useFetcher<typeof action>();
  // Optimistic: show the submitted choice while saving.
  const pending = fetcher.formData;
  const pendingIntent = pending?.get("intent");
  const choice = pendingIntent === "map" ? String(pending!.get("choice")) : pendingIntent === "unmap" ? e.automatic : e.choice;
  const overridden = pendingIntent === "unmap" ? false : pendingIntent === "map" ? true : e.source === "user";
  const id = `map-${e.id}`;

  return (
    <tr>
      <th scope="row">
        <label htmlFor={id}>{e.title}</label>
        {e.custom && <span className={styles.tag}>custom</span>}
      </th>
      <td>
        <fetcher.Form method="post" className={styles.mapForm}>
          <input type="hidden" name="intent" value="map" />
          <input type="hidden" name="templateId" value={e.id} />
          <select
            id={id}
            name="choice"
            value={choice}
            className={styles.select}
            onChange={(ev) => fetcher.submit(ev.currentTarget.form)}
          >
            {OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <noscript>
            <button type="submit">Save</button>
          </noscript>
        </fetcher.Form>
        <span className={styles.source}>
          {fetcher.state !== "idle" ? "Saving…" : overridden ? SOURCE_LABEL.user : SOURCE_LABEL[e.automaticSource]}
          {overridden && fetcher.state === "idle" && (
            <fetcher.Form method="post" className={styles.inlineForm}>
              <input type="hidden" name="intent" value="unmap" />
              <input type="hidden" name="templateId" value={e.id} />
              <button type="submit" className={styles.linkButton}>
                Reset to automatic
              </button>
            </fetcher.Form>
          )}
        </span>
      </td>
      <td>{e.sets}</td>
      <td>{formatDate(e.last)}</td>
    </tr>
  );
}

function Radios({
  name,
  legend,
  value,
  options,
  help,
}: {
  name: string;
  legend: string;
  value: string;
  options: [string, string][];
  help: string;
}) {
  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{legend}</legend>
      <div className={styles.options}>
        {options.map(([v, label]) => (
          <label key={v} className={styles.option}>
            <input type="radio" name={name} value={v} defaultChecked={value === v} />
            {label}
          </label>
        ))}
      </div>
      <p className={styles.help}>{help}</p>
    </fieldset>
  );
}

function Status({ msg, id }: { msg: { error?: string; saved?: string } | null; id?: string }) {
  if (!msg) return null;
  return msg.error ? (
    <span role="alert" id={id} className={styles.errorText}>
      {msg.error}
    </span>
  ) : (
    <span role="status" className={styles.savedText}>
      {msg.saved}
    </span>
  );
}

const THEME_LABEL: Record<Theme, string> = { system: "Match my device", light: "Light", dark: "Dark" };

function Appearance() {
  const saved = useRouteLoaderData<typeof rootLoader>("root")?.theme ?? "system";
  const fetcher = useFetcher();
  const pending = fetcher.formData?.get("theme");
  const theme = isTheme(pending) ? pending : saved;
  return (
    <section id="appearance" className={styles.card} aria-labelledby="appearance-heading">
      <h2 id="appearance-heading" className={styles.sectionTitle}>Appearance</h2>
      <fetcher.Form
        method="post"
        action="/theme"
        onChange={(e) => {
          const value = new FormData(e.currentTarget).get("theme");
          if (!isTheme(value)) return;
          applyTheme(value);
          fetcher.submit({ theme: value, js: "1" }, { method: "post", action: "/theme" });
        }}
      >
        <input type="hidden" name="redirectTo" value="/settings#appearance" />
        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>Theme</legend>
          <div className={styles.options}>
            {THEMES.map((t) => (
              <label key={t} className={styles.option}>
                <input type="radio" name="theme" value={t} checked={theme === t} onChange={() => {}} />
                {THEME_LABEL[t]}
              </label>
            ))}
          </div>
          <p className={styles.help}>Saved on this device. The sun/moon button at the top of each page switches quickly.</p>
        </fieldset>
        <noscript>
          <button type="submit" className={styles.secondary}>Save</button>
        </noscript>
      </fetcher.Form>
    </section>
  );
}
