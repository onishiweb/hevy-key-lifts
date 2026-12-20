ALTER TYPE "sync_status" ADD VALUE 'queued' BEFORE 'running';--> statement-breakpoint
ALTER TABLE "sets" ADD COLUMN "exercise_index" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "sync_state" ADD COLUMN "next_page" integer;--> statement-breakpoint
ALTER TABLE "sync_state" ADD COLUMN "total_workouts" integer;--> statement-breakpoint
ALTER TABLE "sync_state" ADD COLUMN "synced_workouts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sync_state" ADD COLUMN "started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sync_state" ADD COLUMN "heartbeat_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sync_state" ADD COLUMN "events_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN "routine_id" text;--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN "updated_at" timestamp with time zone NOT NULL;--> statement-breakpoint
ALTER TABLE "sync_state" DROP COLUMN "last_workout_cursor";--> statement-breakpoint
ALTER TABLE "sets" ALTER COLUMN "id" SET DATA TYPE text USING "id"::text;--> statement-breakpoint
ALTER TABLE "sets" ALTER COLUMN "id" DROP DEFAULT;--> statement-breakpoint
CREATE INDEX "sets_workout_idx" ON "sets" ("workout_id");