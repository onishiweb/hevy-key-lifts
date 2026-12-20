CREATE TYPE "public"."bodyweight_source" AS ENUM('hevy', 'manual');--> statement-breakpoint
CREATE TYPE "public"."equipment" AS ENUM('raw', 'equipped');--> statement-breakpoint
CREATE TYPE "public"."lift" AS ENUM('squat', 'bench', 'deadlift');--> statement-breakpoint
CREATE TYPE "public"."mapping_kind" AS ENUM('competition', 'variation', 'ignore');--> statement-breakpoint
CREATE TYPE "public"."sex" AS ENUM('m', 'f');--> statement-breakpoint
CREATE TYPE "public"."source" AS ENUM('auto', 'user');--> statement-breakpoint
CREATE TYPE "public"."sync_status" AS ENUM('idle', 'running', 'error');--> statement-breakpoint
CREATE TYPE "public"."unit_pref" AS ENUM('kg', 'lb');--> statement-breakpoint
CREATE TABLE "blocks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date,
	"source" "source" DEFAULT 'auto' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bodyweights" (
	"user_id" uuid NOT NULL,
	"date" date NOT NULL,
	"kg" real NOT NULL,
	"source" "bodyweight_source" NOT NULL,
	CONSTRAINT "bodyweights_user_id_date_pk" PRIMARY KEY("user_id","date")
);
--> statement-breakpoint
CREATE TABLE "exercise_mapping" (
	"user_id" uuid NOT NULL,
	"exercise_template_id" text NOT NULL,
	"lift" "lift",
	"kind" "mapping_kind" NOT NULL,
	"source" "source" DEFAULT 'auto' NOT NULL,
	CONSTRAINT "exercise_mapping_user_id_exercise_template_id_pk" PRIMARY KEY("user_id","exercise_template_id")
);
--> statement-breakpoint
CREATE TABLE "meets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"date" date NOT NULL,
	"federation" text
);
--> statement-breakpoint
CREATE TABLE "oauth_tokens" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"access_token" text NOT NULL,
	"refresh_token" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workout_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"exercise_template_id" text NOT NULL,
	"exercise_title" text NOT NULL,
	"set_index" integer NOT NULL,
	"set_type" text NOT NULL,
	"weight_kg" real,
	"reps" integer,
	"rpe" real,
	"performed_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_state" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"status" "sync_status" DEFAULT 'idle' NOT NULL,
	"last_synced_at" timestamp with time zone,
	"last_workout_cursor" text,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hevy_user_id" text NOT NULL,
	"display_name" text,
	"unit_pref" "unit_pref" DEFAULT 'kg' NOT NULL,
	"sex" "sex",
	"equipment" "equipment" DEFAULT 'raw' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_hevyUserId_unique" UNIQUE("hevy_user_id")
);
--> statement-breakpoint
CREATE TABLE "workouts" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"title" text,
	"raw" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bodyweights" ADD CONSTRAINT "bodyweights_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exercise_mapping" ADD CONSTRAINT "exercise_mapping_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meets" ADD CONSTRAINT "meets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_tokens" ADD CONSTRAINT "oauth_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sets" ADD CONSTRAINT "sets_workout_id_workouts_id_fk" FOREIGN KEY ("workout_id") REFERENCES "public"."workouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sets" ADD CONSTRAINT "sets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_state" ADD CONSTRAINT "sync_state_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workouts" ADD CONSTRAINT "workouts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "blocks_user_start_idx" ON "blocks" USING btree ("user_id","start_date");--> statement-breakpoint
CREATE INDEX "sets_user_template_performed_idx" ON "sets" USING btree ("user_id","exercise_template_id","performed_at");--> statement-breakpoint
CREATE INDEX "workouts_user_started_idx" ON "workouts" USING btree ("user_id","started_at");