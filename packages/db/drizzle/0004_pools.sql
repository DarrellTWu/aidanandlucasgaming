CREATE TYPE "public"."pool_kind" AS ENUM('survivor', 'pickem', 'prop_pickem');--> statement-breakpoint
CREATE TYPE "public"."pool_status" AS ENUM('open', 'live', 'final', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."pool_visibility" AS ENUM('public', 'group');--> statement-breakpoint
CREATE TABLE "pool_entries" (
	"pool_id" text NOT NULL,
	"user_id" text NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"final_rank" integer,
	"final_score" integer,
	"won" boolean,
	CONSTRAINT "pool_entries_pool_id_user_id_pk" PRIMARY KEY("pool_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "pool_picks" (
	"id" text PRIMARY KEY NOT NULL,
	"pool_id" text NOT NULL,
	"user_id" text NOT NULL,
	"round_key" text NOT NULL,
	"slot_key" text NOT NULL,
	"event_id" text NOT NULL,
	"market_type" "market_type" NOT NULL,
	"side" "selection_side" NOT NULL,
	"line" numeric(6, 2),
	"prop_type" text,
	"player_name" text,
	"team" text,
	"confidence" integer,
	"result" "leg_result",
	"picked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pools" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" "pool_kind" NOT NULL,
	"name" text NOT NULL,
	"league" "league" NOT NULL,
	"created_by" text,
	"group_id" text,
	"visibility" "pool_visibility" NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"status" "pool_status" NOT NULL,
	"options" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"system_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finalized_at" timestamp with time zone,
	CONSTRAINT "pools_system_key_unique" UNIQUE("system_key"),
	CONSTRAINT "pools_window" CHECK ("pools"."ends_at" > "pools"."starts_at")
);
--> statement-breakpoint
ALTER TABLE "pool_entries" ADD CONSTRAINT "pool_entries_pool_id_pools_id_fk" FOREIGN KEY ("pool_id") REFERENCES "public"."pools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pool_entries" ADD CONSTRAINT "pool_entries_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pool_picks" ADD CONSTRAINT "pool_picks_pool_id_pools_id_fk" FOREIGN KEY ("pool_id") REFERENCES "public"."pools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pool_picks" ADD CONSTRAINT "pool_picks_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pool_picks" ADD CONSTRAINT "pool_picks_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pools" ADD CONSTRAINT "pools_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pools" ADD CONSTRAINT "pools_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pool_entries_user_idx" ON "pool_entries" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pool_picks_slot_uq" ON "pool_picks" USING btree ("pool_id","user_id","slot_key");--> statement-breakpoint
CREATE INDEX "pool_picks_pool_round_idx" ON "pool_picks" USING btree ("pool_id","round_key");--> statement-breakpoint
CREATE INDEX "pool_picks_event_idx" ON "pool_picks" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "pools_status_idx" ON "pools" USING btree ("status");--> statement-breakpoint
CREATE INDEX "pools_group_idx" ON "pools" USING btree ("group_id");