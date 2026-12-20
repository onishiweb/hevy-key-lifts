DROP INDEX "blocks_user_start_idx";--> statement-breakpoint
ALTER TABLE "blocks" ADD COLUMN "reason" text;--> statement-breakpoint
ALTER TABLE "blocks" ALTER COLUMN "name" DROP NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "blocks_user_start_uq" ON "blocks" ("user_id","start_date");