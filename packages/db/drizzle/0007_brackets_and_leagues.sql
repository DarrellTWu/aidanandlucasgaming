CREATE TYPE "public"."bracket_status" AS ENUM('open', 'live', 'final', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."league_status" AS ENUM('open', 'live', 'final', 'cancelled');--> statement-breakpoint
CREATE TABLE "bracket_entries" (
	"bracket_id" text NOT NULL,
	"user_id" text NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seed" integer,
	"rating_at_seed" integer,
	CONSTRAINT "bracket_entries_bracket_id_user_id_pk" PRIMARY KEY("bracket_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "bracket_matches" (
	"id" text PRIMARY KEY NOT NULL,
	"bracket_id" text NOT NULL,
	"round" integer NOT NULL,
	"slot" integer NOT NULL,
	"user_a_id" text,
	"user_b_id" text,
	"seed_a" integer,
	"seed_b" integer,
	"period_index" integer NOT NULL,
	"window_starts_at" timestamp with time zone NOT NULL,
	"window_ends_at" timestamp with time zone NOT NULL,
	"contest_id" text,
	"winner_user_id" text,
	"decided_by" text,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "brackets" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"created_by" text,
	"group_id" text,
	"visibility" text NOT NULL,
	"invite_code" text NOT NULL,
	"league" text NOT NULL,
	"cadence" text NOT NULL,
	"max_entrants" integer NOT NULL,
	"first_round_starts_at" timestamp with time zone NOT NULL,
	"status" "bracket_status" DEFAULT 'open' NOT NULL,
	"rounds" integer,
	"champion_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finalized_at" timestamp with time zone,
	CONSTRAINT "brackets_invite_code_unique" UNIQUE("invite_code")
);
--> statement-breakpoint
CREATE TABLE "league_matches" (
	"id" text PRIMARY KEY NOT NULL,
	"league_id" text NOT NULL,
	"stage" text NOT NULL,
	"week" integer NOT NULL,
	"slot" integer NOT NULL,
	"user_a_id" text,
	"user_b_id" text,
	"seed_a" integer,
	"seed_b" integer,
	"window_starts_at" timestamp with time zone NOT NULL,
	"window_ends_at" timestamp with time zone NOT NULL,
	"contest_id" text,
	"resolved" boolean DEFAULT false NOT NULL,
	"winner_user_id" text,
	"profit_a" bigint,
	"profit_b" bigint,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "league_members" (
	"league_id" text NOT NULL,
	"user_id" text NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "league_members_league_id_user_id_pk" PRIMARY KEY("league_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "leagues" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"group_id" text NOT NULL,
	"created_by" text,
	"league_filter" text,
	"month_id" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"weeks" integer NOT NULL,
	"status" "league_status" DEFAULT 'open' NOT NULL,
	"playoffs" boolean,
	"champion_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_at" timestamp with time zone,
	"finalized_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "contests" ADD COLUMN "bracket_id" text;--> statement-breakpoint
ALTER TABLE "contests" ADD COLUMN "league_id" text;--> statement-breakpoint
ALTER TABLE "bracket_entries" ADD CONSTRAINT "bracket_entries_bracket_id_brackets_id_fk" FOREIGN KEY ("bracket_id") REFERENCES "public"."brackets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bracket_entries" ADD CONSTRAINT "bracket_entries_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bracket_matches" ADD CONSTRAINT "bracket_matches_bracket_id_brackets_id_fk" FOREIGN KEY ("bracket_id") REFERENCES "public"."brackets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bracket_matches" ADD CONSTRAINT "bracket_matches_user_a_id_user_id_fk" FOREIGN KEY ("user_a_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bracket_matches" ADD CONSTRAINT "bracket_matches_user_b_id_user_id_fk" FOREIGN KEY ("user_b_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bracket_matches" ADD CONSTRAINT "bracket_matches_contest_id_contests_id_fk" FOREIGN KEY ("contest_id") REFERENCES "public"."contests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bracket_matches" ADD CONSTRAINT "bracket_matches_winner_user_id_user_id_fk" FOREIGN KEY ("winner_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brackets" ADD CONSTRAINT "brackets_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brackets" ADD CONSTRAINT "brackets_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brackets" ADD CONSTRAINT "brackets_champion_user_id_user_id_fk" FOREIGN KEY ("champion_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_matches" ADD CONSTRAINT "league_matches_league_id_leagues_id_fk" FOREIGN KEY ("league_id") REFERENCES "public"."leagues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_matches" ADD CONSTRAINT "league_matches_user_a_id_user_id_fk" FOREIGN KEY ("user_a_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_matches" ADD CONSTRAINT "league_matches_user_b_id_user_id_fk" FOREIGN KEY ("user_b_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_matches" ADD CONSTRAINT "league_matches_contest_id_contests_id_fk" FOREIGN KEY ("contest_id") REFERENCES "public"."contests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_matches" ADD CONSTRAINT "league_matches_winner_user_id_user_id_fk" FOREIGN KEY ("winner_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_members" ADD CONSTRAINT "league_members_league_id_leagues_id_fk" FOREIGN KEY ("league_id") REFERENCES "public"."leagues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_members" ADD CONSTRAINT "league_members_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leagues" ADD CONSTRAINT "leagues_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leagues" ADD CONSTRAINT "leagues_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leagues" ADD CONSTRAINT "leagues_champion_user_id_user_id_fk" FOREIGN KEY ("champion_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bracket_entries_user_idx" ON "bracket_entries" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bracket_matches_slot_uq" ON "bracket_matches" USING btree ("bracket_id","round","slot");--> statement-breakpoint
CREATE INDEX "bracket_matches_contest_idx" ON "bracket_matches" USING btree ("contest_id");--> statement-breakpoint
CREATE INDEX "brackets_status_idx" ON "brackets" USING btree ("status");--> statement-breakpoint
CREATE INDEX "brackets_group_idx" ON "brackets" USING btree ("group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "league_matches_slot_uq" ON "league_matches" USING btree ("league_id","stage","week","slot");--> statement-breakpoint
CREATE INDEX "league_matches_contest_idx" ON "league_matches" USING btree ("contest_id");--> statement-breakpoint
CREATE INDEX "league_members_user_idx" ON "league_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "leagues_status_idx" ON "leagues" USING btree ("status");--> statement-breakpoint
CREATE INDEX "leagues_group_idx" ON "leagues" USING btree ("group_id");--> statement-breakpoint
ALTER TABLE "contests" ADD CONSTRAINT "contests_bracket_id_brackets_id_fk" FOREIGN KEY ("bracket_id") REFERENCES "public"."brackets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contests" ADD CONSTRAINT "contests_league_id_leagues_id_fk" FOREIGN KEY ("league_id") REFERENCES "public"."leagues"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contests_bracket_idx" ON "contests" USING btree ("bracket_id");--> statement-breakpoint
CREATE INDEX "contests_league_idx" ON "contests" USING btree ("league_id");