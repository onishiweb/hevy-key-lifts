import { and, asc, desc, eq, gt, sql } from "drizzle-orm";
import { db } from "~/db/client.server";
import { blocks, workouts } from "~/db/schema";
import { blockEnds, encodeReason, suggestBlocks, type TrainingDay } from "~/domain/blocks";

export type StoredBlock = typeof blocks.$inferSelect;

/** One entry per training day (in the user's time zone), with the routines used that day. */
export async function trainingDays(userId: string, timeZone: string): Promise<TrainingDay[]> {
  const rows = await db
    .select({ day: sql<string>`(${workouts.startedAt} at time zone ${timeZone})::date::text`, routineId: workouts.routineId })
    .from(workouts)
    .where(eq(workouts.userId, userId))
    .orderBy(asc(workouts.startedAt));
  const byDay = new Map<string, (string | null)[]>();
  for (const r of rows) byDay.set(r.day, [...(byDay.get(r.day) ?? []), r.routineId]);
  return [...byDay].map(([date, routineIds]) => ({ date, routineIds }));
}

export function listBlocks(userId: string) {
  return db.select().from(blocks).where(eq(blocks.userId, userId)).orderBy(asc(blocks.startDate));
}

/** Rewrite every block's endDate as the day before the next start (last = open). */
export async function normaliseBlockEnds(userId: string) {
  const current = await listBlocks(userId);
  for (const b of blockEnds(current)) {
    const before = current.find((c) => c.id === b.id);
    if (before && before.endDate !== b.endDate) {
      await db.update(blocks).set({ endDate: b.endDate }).where(eq(blocks.id, b.id));
    }
  }
}

async function insertSuggestions(userId: string, days: TrainingDay[], after: string | null) {
  const suggestions = suggestBlocks(days).filter((s) => after === null || s.startDate > after);
  if (suggestions.length === 0) return;
  await db
    .insert(blocks)
    .values(
      suggestions.map((s) => ({
        userId,
        startDate: s.startDate,
        endDate: s.endDate,
        source: "auto" as const,
        reason: encodeReason(s.reason),
      })),
    )
    .onConflictDoNothing();
}

/**
 * Make sure the user has blocks. First visit: store the suggestions. Later:
 * if the current (last) block is still an untouched suggestion, add any new
 * boundaries that recent training created after it. Edited blocks are never
 * changed here.
 */
export async function ensureBlocks(userId: string, timeZone: string): Promise<StoredBlock[]> {
  const existing = await listBlocks(userId);
  const latest = existing.at(-1);
  if (latest && latest.source === "user") return existing;

  const days = await trainingDays(userId, timeZone);
  await insertSuggestions(userId, days, latest?.startDate ?? null);
  await normaliseBlockEnds(userId);
  return listBlocks(userId);
}

/**
 * Replace suggested blocks after the last block the user created or edited
 * with fresh suggestions. Nothing the user touched is removed.
 */
export async function resuggestBlocks(userId: string, timeZone: string) {
  const [lastUserBlock] = await db
    .select({ startDate: blocks.startDate })
    .from(blocks)
    .where(and(eq(blocks.userId, userId), eq(blocks.source, "user")))
    .orderBy(desc(blocks.startDate))
    .limit(1);
  const after = lastUserBlock?.startDate ?? null;
  await db
    .delete(blocks)
    .where(and(eq(blocks.userId, userId), eq(blocks.source, "auto"), after ? gt(blocks.startDate, after) : undefined));
  await insertSuggestions(userId, await trainingDays(userId, timeZone), after);
  await normaliseBlockEnds(userId);
}

export async function renameBlock(userId: string, id: string, name: string) {
  const clean = name.trim().slice(0, 60);
  await db
    .update(blocks)
    .set({ name: clean || null, source: "user" })
    .where(and(eq(blocks.userId, userId), eq(blocks.id, id)));
}

/** Merge a block into the one before it (the earlier block absorbs its dates). */
export async function mergeIntoPrevious(userId: string, id: string): Promise<boolean> {
  const all = await listBlocks(userId);
  const i = all.findIndex((b) => b.id === id);
  if (i <= 0) return false;
  await db.delete(blocks).where(and(eq(blocks.userId, userId), eq(blocks.id, id)));
  await db.update(blocks).set({ source: "user" }).where(eq(blocks.id, all[i - 1]!.id));
  await normaliseBlockEnds(userId);
  return true;
}

/** Start a new block on `date`, which must fall inside the block after its first day. */
export async function splitBlock(userId: string, id: string, date: string): Promise<boolean> {
  const all = await listBlocks(userId);
  const b = all.find((x) => x.id === id);
  if (!b || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  if (date <= b.startDate || (b.endDate !== null && date > b.endDate)) return false;
  await db.insert(blocks).values({ userId, startDate: date, source: "user", reason: null }).onConflictDoNothing();
  await db.update(blocks).set({ source: "user" }).where(eq(blocks.id, b.id));
  await normaliseBlockEnds(userId);
  return true;
}
