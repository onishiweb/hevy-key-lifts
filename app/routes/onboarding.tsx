import { desc, eq, sql } from "drizzle-orm";
import { ThemeToggle } from "~/components/ThemeToggle";
import { useId, useState } from "react";
import { data, Form, redirect, useNavigation } from "react-router";
import { BrowserTimeZoneInput } from "~/components/TimeZone";
import { dayIn } from "~/domain/history";
import { isValidTimeZone, userTimeZone } from "~/lib/time-zone";
import { db } from "~/db/client.server";
import { bodyweights, syncState, users } from "~/db/schema";
import { kgToLb } from "~/domain/units";
import { hevyGet } from "~/hevy/client.server";
import type { HevyBodyMeasurementsPage } from "~/hevy/types";
import { parseOnboardingForm, type OnboardingErrors, type Unit } from "~/lib/onboarding";
import { requireUserId } from "~/lib/session.server";
import type { Route } from "./+types/onboarding";
import styles from "./onboarding.module.css";

export function meta() {
  return [{ title: "Set up · Key Lifts" }];
}

type Prefill = { kg: number; date: string };

/** Latest bodyweight: synced rows first, else straight from Hevy (sync may still be running). */
async function latestBodyweight(userId: string): Promise<Prefill | null> {
  const [row] = await db
    .select({ kg: bodyweights.kg, date: bodyweights.date })
    .from(bodyweights)
    .where(eq(bodyweights.userId, userId))
    .orderBy(desc(bodyweights.date))
    .limit(1);
  if (row) return row;
  try {
    const page = await hevyGet<HevyBodyMeasurementsPage>(userId, "/v1/body_measurements", {
      page: 1,
      pageSize: 10,
    });
    const m = page.body_measurements.find((b) => typeof b.weight_kg === "number" && b.weight_kg > 0);
    return m ? { kg: m.weight_kg as number, date: m.date } : null;
  } catch (error) {
    console.warn(`Onboarding bodyweight prefill failed: ${String(error)}`);
    return null;
  }
}

export async function loader({ request }: Route.LoaderArgs) {
  const userId = await requireUserId(request);
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user) throw redirect("/");
  // ?edit=1 reopens the form (e.g. "Add your bodyweight" on the dashboard).
  const editing = new URL(request.url).searchParams.get("edit") === "1";
  if (user.onboardedAt && !editing) throw redirect("/");

  return {
    unit: user.unitPref,
    sex: user.sex,
    prefill: await latestBodyweight(userId),
    editing,
  };
}

export async function action({ request }: Route.ActionArgs) {
  const userId = await requireUserId(request);
  const form = await request.formData();
  const parsed = parseOnboardingForm(form);
  if (!parsed.ok) return data({ errors: parsed.errors }, { status: 400 });

  const { unit, sex, bodyweightKg, bodyweightFromHevy } = parsed.values;
  // The browser's zone, unless one is already stored (Settings wins).
  const browserZone = form.get("timeZone");
  const [current] = await db.select({ timeZone: users.timeZone }).from(users).where(eq(users.id, userId));
  const timeZone = current?.timeZone ?? (isValidTimeZone(browserZone) ? browserZone : null);

  await db
    .update(users)
    .set({ unitPref: unit, sex, onboardedAt: sql`now()`, timeZone })
    .where(eq(users.id, userId));

  if (bodyweightKg !== null) {
    const prefillDate = String(form.get("prefillDate") ?? "");
    const fromHevy = bodyweightFromHevy && /^\d{4}-\d{2}-\d{2}$/.test(prefillDate);
    // Unchanged Hevy value: store it as Hevy's (the sync would import the same row).
    // Edited or new: a manual entry for today, which Hevy syncs never overwrite.
    const row = fromHevy
      ? { userId, date: prefillDate, kg: bodyweightKg, source: "hevy" as const }
      : { userId, date: dayIn(new Date(), userTimeZone({ timeZone })), kg: bodyweightKg, source: "manual" as const };
    await db
      .insert(bodyweights)
      .values(row)
      .onConflictDoUpdate({
        target: [bodyweights.userId, bodyweights.date],
        set: { kg: row.kg, source: row.source },
      });
  }

  const [state] = await db
    .select({ lastSyncedAt: syncState.lastSyncedAt })
    .from(syncState)
    .where(eq(syncState.userId, userId));
  return redirect(state?.lastSyncedAt ? "/dashboard" : "/sync");
}

const toDisplay = (kg: number, unit: Unit) =>
  String(Math.round((unit === "lb" ? kgToLb(kg) : kg) * 10) / 10);

export default function Onboarding({ loaderData, actionData }: Route.ComponentProps) {
  const { prefill } = loaderData;
  const errors: OnboardingErrors = actionData?.errors ?? {};
  const navigation = useNavigation();
  const [unit, setUnit] = useState<Unit>(loaderData.unit);
  const [bodyweight, setBodyweight] = useState(prefill ? toDisplay(prefill.kg, loaderData.unit) : "");
  const ids = { sexHelp: useId(), sexError: useId(), bw: useId(), bwHelp: useId(), bwError: useId() };

  function switchUnit(next: Unit) {
    if (next === unit) return;
    const n = Number(bodyweight.replace(",", "."));
    if (bodyweight.trim() !== "" && Number.isFinite(n) && n > 0) {
      const kg = unit === "lb" ? n * 0.45359237 : n;
      setBodyweight(toDisplay(kg, next));
    }
    setUnit(next);
  }

  return (
    <main className={styles.main}>
      <div className={styles.topbar}>
        <ThemeToggle />
      </div>
      <h1 className={styles.title}>{loaderData.editing ? "Your details" : "Two quick things"}</h1>
      <p className={styles.lede}>
        {loaderData.editing
          ? "Used to work out your GL points."
          : "These let Key Lifts work out your GL points. Your Hevy history is importing in the background meanwhile."}
      </p>

      <Form method="post" className={styles.form} noValidate>
        <BrowserTimeZoneInput />
        {prefill && <input type="hidden" name="prefillKg" value={prefill.kg} />}
        {prefill && <input type="hidden" name="prefillDate" value={prefill.date} />}

        <fieldset className={styles.fieldset} aria-describedby={`${ids.sexHelp}${errors.sex ? ` ${ids.sexError}` : ""}`}>
          <legend className={styles.legend}>Category</legend>
          <p id={ids.sexHelp} className={styles.help}>
            IPF GL points use separate formulas for men and women.
          </p>
          <div className={styles.options}>
            {(
              [
                ["m", "Men's"],
                ["f", "Women's"],
                ["unspecified", "Prefer not to say"],
              ] as const
            ).map(([value, label]) => (
              <label key={value} className={styles.option}>
                <input
                  type="radio"
                  name="sex"
                  value={value}
                  defaultChecked={(loaderData.sex ?? "") === value}
                  required
                />
                {label}
              </label>
            ))}
          </div>
          {errors.sex && <p id={ids.sexError} className={styles.error}>{errors.sex}</p>}
          <p className={styles.help}>&ldquo;Prefer not to say&rdquo; hides GL points. You can change this later in Settings.</p>
        </fieldset>

        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>Units</legend>
          <div className={styles.options}>
            {(["kg", "lb"] as const).map((u) => (
              <label key={u} className={styles.option}>
                <input
                  type="radio"
                  name="unit"
                  value={u}
                  checked={unit === u}
                  onChange={() => switchUnit(u)}
                />
                {u}
              </label>
            ))}
          </div>
          {errors.unit && <p className={styles.error}>{errors.unit}</p>}
          <p className={styles.help}>Taken from your Hevy settings. Meet attempts are always shown in kg too.</p>
        </fieldset>

        <div className={styles.field}>
          <label htmlFor={ids.bw} className={styles.legend}>
            Bodyweight <span className={styles.optional}>(optional)</span>
          </label>
          <div className={styles.inputRow}>
            <input
              id={ids.bw}
              name="bodyweight"
              inputMode="decimal"
              autoComplete="off"
              className={styles.input}
              value={bodyweight}
              onChange={(e) => setBodyweight(e.target.value)}
              aria-invalid={errors.bodyweight ? true : undefined}
              aria-describedby={`${ids.bwHelp}${errors.bodyweight ? ` ${ids.bwError}` : ""}`}
            />
            <span className={styles.suffix}>{unit}</span>
          </div>
          {errors.bodyweight && <p id={ids.bwError} className={styles.error}>{errors.bodyweight}</p>}
          <p id={ids.bwHelp} className={styles.help}>
            {prefill
              ? `From your Hevy body measurements on ${new Date(`${prefill.date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}. Change it if it's out of date.`
              : "Without a bodyweight, GL points stay hidden until you add one."}
          </p>
        </div>

        <button type="submit" className={styles.button} disabled={navigation.state !== "idle"}>
          {navigation.state !== "idle" ? "Saving…" : "Continue"}
        </button>
      </Form>
    </main>
  );
}
