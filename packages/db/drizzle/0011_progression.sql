CREATE TABLE "user_fandom" (
	"user_id" text NOT NULL,
	"league" text NOT NULL,
	"team_id" text NOT NULL,
	"picked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_fandom_user_id_league_pk" PRIMARY KEY("user_id","league")
);
--> statement-breakpoint
CREATE TABLE "user_profile_cosmetics" (
	"user_id" text PRIMARY KEY NOT NULL,
	"avatar" text,
	"frame" text,
	"title" text,
	"skin" text
);
--> statement-breakpoint
CREATE TABLE "xp_entries" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"amount" integer NOT NULL,
	"reason" text NOT NULL,
	"ref" text,
	"day" text,
	"dedupe_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "xp_entries_amount_pos" CHECK ("xp_entries"."amount" > 0)
);
--> statement-breakpoint
ALTER TABLE "user_onboarding" ADD COLUMN "leaderboard_visited_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_onboarding" ADD COLUMN "level_seen" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "user_fandom" ADD CONSTRAINT "user_fandom_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_profile_cosmetics" ADD CONSTRAINT "user_profile_cosmetics_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "xp_entries" ADD CONSTRAINT "xp_entries_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "xp_entries_user_dedupe_uq" ON "xp_entries" USING btree ("user_id","dedupe_key");--> statement-breakpoint
CREATE INDEX "xp_entries_user_day_idx" ON "xp_entries" USING btree ("user_id","reason","day");