ALTER TYPE "public"."market_type" ADD VALUE 'player_prop';--> statement-breakpoint
ALTER TABLE "markets" DROP CONSTRAINT "markets_event_type_uq";--> statement-breakpoint
ALTER TABLE "bet_legs" ADD COLUMN "prop_type" text;--> statement-breakpoint
ALTER TABLE "bet_legs" ADD COLUMN "player_name" text;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "player_stats" jsonb;--> statement-breakpoint
ALTER TABLE "markets" ADD COLUMN "prop_type" text;--> statement-breakpoint
ALTER TABLE "markets" ADD COLUMN "player_name" text;--> statement-breakpoint
CREATE UNIQUE INDEX "markets_event_type_uq" ON "markets" USING btree ("event_id","type") WHERE "markets"."prop_type" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "markets_event_prop_uq" ON "markets" USING btree ("event_id","prop_type","player_name") WHERE "markets"."prop_type" is not null;--> statement-breakpoint
ALTER TABLE "markets" ADD CONSTRAINT "markets_prop_fields" CHECK (("markets"."prop_type" is null) = ("markets"."player_name" is null));