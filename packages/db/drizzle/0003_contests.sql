CREATE TYPE "public"."contest_kind" AS ENUM('duel', 'tournament');--> statement-breakpoint
CREATE TYPE "public"."contest_status" AS ENUM('pending', 'open', 'live', 'final', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."contest_visibility" AS ENUM('public', 'group', 'invite');--> statement-breakpoint
ALTER TYPE "public"."ledger_kind" ADD VALUE 'contest_grant';--> statement-breakpoint
CREATE TABLE "contest_entries" (
	"contest_id" text NOT NULL,
	"user_id" text NOT NULL,
	"wallet_id" text NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"final_rank" integer,
	"final_score" bigint,
	"played" boolean,
	"rating_before" integer,
	"rating_after" integer,
	CONSTRAINT "contest_entries_contest_id_user_id_pk" PRIMARY KEY("contest_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "contests" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" "contest_kind" NOT NULL,
	"name" text NOT NULL,
	"created_by" text,
	"group_id" text,
	"visibility" "contest_visibility" NOT NULL,
	"leagues" jsonb,
	"bankroll" bigint DEFAULT 1000 NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"max_entrants" integer,
	"status" "contest_status" NOT NULL,
	"system_key" text,
	"invited_user_id" text,
	"winner_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finalized_at" timestamp with time zone,
	CONSTRAINT "contests_system_key_unique" UNIQUE("system_key"),
	CONSTRAINT "contests_window" CHECK ("contests"."ends_at" > "contests"."starts_at"),
	CONSTRAINT "contests_bankroll_pos" CHECK ("contests"."bankroll" > 0)
);
--> statement-breakpoint
CREATE TABLE "duel_ratings" (
	"user_id" text PRIMARY KEY NOT NULL,
	"rating" integer DEFAULT 1200 NOT NULL,
	"wins" integer DEFAULT 0 NOT NULL,
	"losses" integer DEFAULT 0 NOT NULL,
	"draws" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "wallets" DROP CONSTRAINT "wallets_user_season_uq";--> statement-breakpoint
ALTER TABLE "bets" ADD COLUMN "contest_id" text;--> statement-breakpoint
ALTER TABLE "wallets" ADD COLUMN "contest_id" text;--> statement-breakpoint
ALTER TABLE "contest_entries" ADD CONSTRAINT "contest_entries_contest_id_contests_id_fk" FOREIGN KEY ("contest_id") REFERENCES "public"."contests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_entries" ADD CONSTRAINT "contest_entries_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_entries" ADD CONSTRAINT "contest_entries_wallet_id_wallets_id_fk" FOREIGN KEY ("wallet_id") REFERENCES "public"."wallets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contests" ADD CONSTRAINT "contests_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contests" ADD CONSTRAINT "contests_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contests" ADD CONSTRAINT "contests_invited_user_id_user_id_fk" FOREIGN KEY ("invited_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contests" ADD CONSTRAINT "contests_winner_user_id_user_id_fk" FOREIGN KEY ("winner_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duel_ratings" ADD CONSTRAINT "duel_ratings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contest_entries_user_idx" ON "contest_entries" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "contests_status_idx" ON "contests" USING btree ("status");--> statement-breakpoint
CREATE INDEX "contests_group_idx" ON "contests" USING btree ("group_id");--> statement-breakpoint
ALTER TABLE "bets" ADD CONSTRAINT "bets_contest_id_contests_id_fk" FOREIGN KEY ("contest_id") REFERENCES "public"."contests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_contest_id_contests_id_fk" FOREIGN KEY ("contest_id") REFERENCES "public"."contests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bets_contest_idx" ON "bets" USING btree ("contest_id");--> statement-breakpoint
CREATE UNIQUE INDEX "wallets_user_season_uq" ON "wallets" USING btree ("user_id","season_id") WHERE "wallets"."contest_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "wallets_user_contest_uq" ON "wallets" USING btree ("user_id","contest_id") WHERE "wallets"."contest_id" is not null;