CREATE TYPE "score_kind" AS ENUM('gl', 'dots');--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "score_pref" "score_kind" DEFAULT 'gl'::"score_kind" NOT NULL;