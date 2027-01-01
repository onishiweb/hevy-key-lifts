import {
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  primaryKey,
  real,
  snakeCase,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// camelCase keys in TS, snake_case columns in Postgres.
const pgTable = snakeCase.table;

// All weights are stored in kg (PLAN.md principle 5).

export const unitPref = pgEnum("unit_pref", ["kg", "lb"]);
export const sex = pgEnum("sex", ["m", "f"]);
export const equipment = pgEnum("equipment", ["raw", "equipped"]);
export const scoreKind = pgEnum("score_kind", ["gl", "dots"]);
export const syncStatus = pgEnum("sync_status", [
  "idle",
  "queued",
  "running",
  "error",
]);
export const lift = pgEnum("lift", ["squat", "bench", "deadlift"]);
export const mappingKind = pgEnum("mapping_kind", [
  "competition",
  "variation",
  "ignore",
]);
export const source = pgEnum("source", ["auto", "user"]);
export const bodyweightSource = pgEnum("bodyweight_source", ["hevy", "manual"]);

export const users = pgTable("users", {
  id: uuid().primaryKey().defaultRandom(),
  hevyUserId: text().notNull().unique(),
  displayName: text(),
  unitPref: unitPref().notNull().default("kg"),
  sex: sex(),
  equipment: equipment().notNull().default("raw"),
  /** Relative score shown with totals. PLAN: GL default, DOTS a toggle. */
  scorePref: scoreKind().notNull().default("gl"),
  /**
   * IANA time zone (e.g. "Europe/London") that sessions' calendar days are
   * counted in. Detected from the browser once, changeable in Settings. Null
   * means UTC.
   */
  timeZone: text(),
  /** Set when the user finishes (or skips through) onboarding. */
  onboardedAt: timestamp({ withTimezone: true }),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

export const oauthTokens = pgTable("oauth_tokens", {
  userId: uuid()
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  // Encrypted at rest; never store plaintext tokens.
  accessToken: text().notNull(),
  refreshToken: text().notNull(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
  // Lease for refreshing. Hevy refresh tokens are single-use, so only one
  // request may refresh at a time; others wait for the new token.
  refreshLockUntil: timestamp({ withTimezone: true }),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

export const syncState = pgTable("sync_state", {
  userId: uuid()
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  status: syncStatus().notNull().default("idle"),
  /** Last time a full or incremental sync finished. */
  lastSyncedAt: timestamp({ withTimezone: true }),
  error: text(),
  // Initial-sync progress. Hevy pages newest-first, 10 per page.
  /** Next /v1/workouts page to fetch (resume point); null when not mid-sync. */
  nextPage: integer(),
  totalWorkouts: integer(),
  syncedWorkouts: integer().notNull().default(0),
  startedAt: timestamp({ withTimezone: true }),
  /** Updated while a sync runs; a stale heartbeat means the run died. */
  heartbeatAt: timestamp({ withTimezone: true }),
  /** Incremental sync reads /v1/workouts/events?since= this. Must always be passed. */
  eventsSince: timestamp({ withTimezone: true }),
});

export const workouts = pgTable(
  "workouts",
  {
    id: text().primaryKey(), // Hevy workout id
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    startedAt: timestamp({ withTimezone: true }).notNull(),
    endedAt: timestamp({ withTimezone: true }),
    title: text(),
    routineId: text(),
    /** Hevy's updated_at, to skip unchanged workouts on resync. */
    updatedAt: timestamp({ withTimezone: true }).notNull(),
    /** When a sync last saw this workout in Hevy. Rows a full sync didn't see were deleted in Hevy. */
    syncedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    // Original Hevy payload, so data can be reprocessed without a resync.
    raw: jsonb().notNull(),
  },
  (t) => [index("workouts_user_started_idx").on(t.userId, t.startedAt)],
);

export const sets = pgTable(
  "sets",
  {
    /** Deterministic "<workoutId>:<exerciseIndex>:<setIndex>" so resyncs are plain upserts. */
    id: text().primaryKey(),
    workoutId: text()
      .notNull()
      .references(() => workouts.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    exerciseTemplateId: text().notNull(),
    exerciseTitle: text().notNull(),
    exerciseIndex: integer().notNull(),
    setIndex: integer().notNull(),
    setType: text().notNull(), // warmup | normal | failure | dropset (per Hevy)
    weightKg: real(),
    reps: integer(),
    rpe: real(),
    performedAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [
    index("sets_workout_idx").on(t.workoutId),
    index("sets_user_template_performed_idx").on(
      t.userId,
      t.exerciseTemplateId,
      t.performedAt,
    ),
  ],
);

export const exerciseMapping = pgTable(
  "exercise_mapping",
  {
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    exerciseTemplateId: text().notNull(),
    lift: lift(), // null = not a S/B/D movement
    kind: mappingKind().notNull(),
    source: source().notNull().default("auto"),
  },
  (t) => [primaryKey({ columns: [t.userId, t.exerciseTemplateId] })],
);

export const bodyweights = pgTable(
  "bodyweights",
  {
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date().notNull(),
    kg: real().notNull(),
    source: bodyweightSource().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.date] })],
);

export const blocks = pgTable(
  "blocks",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Null until the user names it; shown as "Block N" meanwhile. */
    name: text(),
    startDate: date().notNull(),
    /** Day before the next block starts; null for the current (last) block. Kept in sync by normaliseBlockEnds(). */
    endDate: date(),
    /** auto = suggested and untouched; user = created or edited (never replaced by re-suggesting). */
    source: source().notNull().default("auto"),
    /** Why the suggestion started here, e.g. "gap:9" or "routines". */
    reason: text(),
  },
  (t) => [uniqueIndex("blocks_user_start_uq").on(t.userId, t.startDate)],
);

export const meets = pgTable("meets", {
  id: uuid().primaryKey().defaultRandom(),
  userId: uuid()
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text().notNull(),
  date: date().notNull(),
  federation: text(),
});
