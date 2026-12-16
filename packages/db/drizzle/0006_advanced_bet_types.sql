CREATE TYPE "public"."futures_status" AS ENUM('open', 'closed', 'settled');--> statement-breakpoint
ALTER TYPE "public"."bet_status" ADD VALUE 'closed';--> statement-breakpoint
ALTER TYPE "public"."ledger_kind" ADD VALUE 'bet_close';--> statement-breakpoint
CREATE TABLE "bet_futures" (
	"bet_id" text PRIMARY KEY NOT NULL,
	"market_id" text NOT NULL,
	"selection_id" text NOT NULL,
	"team" text NOT NULL,
	"american_odds" integer NOT NULL,
	"result" "leg_result"
);
--> statement-breakpoint
CREATE TABLE "bet_groups" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" text DEFAULT 'round_robin' NOT NULL,
	"contest_id" text,
	"selection_count" integer NOT NULL,
	"legs_per_parlay" integer NOT NULL,
	"stake_per_bet" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "futures_markets" (
	"id" text PRIMARY KEY NOT NULL,
	"league" "league" NOT NULL,
	"period_key" text NOT NULL,
	"title" text NOT NULL,
	"status" "futures_status" DEFAULT 'open' NOT NULL,
	"closes_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"winner_selection_id" text,
	"settled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "futures_selections" (
	"id" text PRIMARY KEY NOT NULL,
	"market_id" text NOT NULL,
	"team" text NOT NULL,
	"american_odds" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bets" ADD COLUMN "kind" text DEFAULT 'standard' NOT NULL;--> statement-breakpoint
ALTER TABLE "bets" ADD COLUMN "group_id" text;--> statement-breakpoint
ALTER TABLE "bets" ADD COLUMN "is_live" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "markets" ADD COLUMN "live" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "markets" ADD COLUMN "player_team" text;--> statement-breakpoint
ALTER TABLE "bet_futures" ADD CONSTRAINT "bet_futures_bet_id_bets_id_fk" FOREIGN KEY ("bet_id") REFERENCES "public"."bets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bet_futures" ADD CONSTRAINT "bet_futures_market_id_futures_markets_id_fk" FOREIGN KEY ("market_id") REFERENCES "public"."futures_markets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bet_futures" ADD CONSTRAINT "bet_futures_selection_id_futures_selections_id_fk" FOREIGN KEY ("selection_id") REFERENCES "public"."futures_selections"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bet_groups" ADD CONSTRAINT "bet_groups_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bet_groups" ADD CONSTRAINT "bet_groups_contest_id_contests_id_fk" FOREIGN KEY ("contest_id") REFERENCES "public"."contests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "futures_selections" ADD CONSTRAINT "futures_selections_market_id_futures_markets_id_fk" FOREIGN KEY ("market_id") REFERENCES "public"."futures_markets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bet_groups_user_idx" ON "bet_groups" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "futures_markets_league_period_uq" ON "futures_markets" USING btree ("league","period_key");--> statement-breakpoint
CREATE INDEX "futures_selections_market_idx" ON "futures_selections" USING btree ("market_id");--> statement-breakpoint
ALTER TABLE "bets" ADD CONSTRAINT "bets_group_id_bet_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."bet_groups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bets_group_idx" ON "bets" USING btree ("group_id");