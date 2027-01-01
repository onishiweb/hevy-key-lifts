import { and, eq } from "drizzle-orm";
import { redirect } from "react-router";
import { db } from "~/db/client.server";
import { bodyweights, exerciseMapping, sets, syncState, users } from "~/db/schema";
import { powerlifting, type Lift } from "~/disciplines/powerlifting";
import type { MappingOverride } from "~/domain/classifier";
import { dailyBests, dailySingles, dayIn } from "~/domain/history";
import { userTimeZone } from "~/lib/time-zone";

/** The zone a user's days are counted in (UTC until one is stored). */
export async function getUserTimeZone(userId: string): Promise<string> {
  const [user] = await db.select({ timeZone: users.timeZone }).from(users).where(eq(users.id, userId));
  return userTimeZone({ timeZone: user?.timeZone ?? null });
}

/**
 * Everything the lift views compute from: the user, their synced sets run
 * through the classifier, singles and bodyweights. Shared by the dashboard
 * and the lift pages so their numbers can never disagree.
 * Redirects to onboarding or sync when the user isn't ready yet.
 */
export async function loadLiftData(userId: string) {
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user) throw redirect("/");
  if (!user.onboardedAt) throw redirect("/onboarding");

  const [[sync], rows, mappings, bws] = await Promise.all([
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

  // Each set's calendar day in the user's time zone, worked out once here.
  const timeZone = userTimeZone(user);
  const logged = rows.map((s) => ({ ...s, day: dayIn(s.performedAt, timeZone) }));

  const overrides = new Map<string, MappingOverride<Lift>>(
    mappings.map((m) => [m.exerciseTemplateId, { lift: m.lift, kind: m.kind }]),
  );

  return {
    user,
    logged,
    overrides,
    lastSyncedAt: sync.lastSyncedAt,
    daily: dailyBests(logged, powerlifting, overrides),
    singles: dailySingles(logged, powerlifting, overrides),
    bodyweights: bws,
    timeZone,
    today: dayIn(new Date(), timeZone),
  };
}
