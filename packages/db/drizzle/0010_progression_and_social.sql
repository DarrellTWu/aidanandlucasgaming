CREATE TABLE "notification_prefs" (
	"user_id" text PRIMARY KEY NOT NULL,
	"bets" boolean DEFAULT true NOT NULL,
	"competitions" boolean DEFAULT true NOT NULL,
	"social" boolean DEFAULT true NOT NULL,
	"achievements" boolean DEFAULT true NOT NULL,
	"push_bets" boolean DEFAULT true NOT NULL,
	"push_competitions" boolean DEFAULT true NOT NULL,
	"push_social" boolean DEFAULT true NOT NULL,
	"push_achievements" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"href" text,
	"dedupe_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone,
	"pushed_at" timestamp with time zone,
	"push_pending" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "push_subscriptions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_success_at" timestamp with time zone,
	"failure_count" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_cosmetic_grants" (
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"cosmetic_id" text NOT NULL,
	"source" text NOT NULL,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	CONSTRAINT "user_cosmetic_grants_user_id_kind_cosmetic_id_pk" PRIMARY KEY("user_id","kind","cosmetic_id")
);
--> statement-breakpoint
CREATE TABLE "user_fandom" (
	"user_id" text NOT NULL,
	"league" text NOT NULL,
	"team_id" text NOT NULL,
	"picked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_fandom_user_id_league_pk" PRIMARY KEY("user_id","league")
);
--> statement-breakpoint
CREATE TABLE "user_main_sport" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"season_id" text NOT NULL,
	"league" text NOT NULL,
	"set_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_mission_state" (
	"user_id" text PRIMARY KEY NOT NULL,
	"last_deal_day" text,
	"last_reroll_day" text,
	"deal_count" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_missions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"slot" integer NOT NULL,
	"template_id" text NOT NULL,
	"league" text,
	"status" text DEFAULT 'active' NOT NULL,
	"dealt_at" timestamp with time zone NOT NULL,
	"dealt_day" text NOT NULL,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "user_onboarding" (
	"user_id" text PRIMARY KEY NOT NULL,
	"odds_guide_read_at" timestamp with time zone,
	"checklist_dismissed_at" timestamp with time zone,
	"leaderboard_visited_at" timestamp with time zone,
	"level_seen" integer DEFAULT 1 NOT NULL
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
CREATE TABLE "user_showcase" (
	"user_id" text NOT NULL,
	"achievement_id" text NOT NULL,
	"slot" integer NOT NULL,
	"pinned_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_showcase_user_id_achievement_id_pk" PRIMARY KEY("user_id","achievement_id")
);
--> statement-breakpoint
CREATE TABLE "user_streaks" (
	"user_id" text PRIMARY KEY NOT NULL,
	"current" integer DEFAULT 0 NOT NULL,
	"longest" integer DEFAULT 0 NOT NULL,
	"freezes" integer DEFAULT 0 NOT NULL,
	"last_day" text,
	"break_from_day" text,
	"refreshed_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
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
ALTER TABLE "notification_prefs" ADD CONSTRAINT "notification_prefs_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_cosmetic_grants" ADD CONSTRAINT "user_cosmetic_grants_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_fandom" ADD CONSTRAINT "user_fandom_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_main_sport" ADD CONSTRAINT "user_main_sport_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_mission_state" ADD CONSTRAINT "user_mission_state_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_missions" ADD CONSTRAINT "user_missions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_onboarding" ADD CONSTRAINT "user_onboarding_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_profile_cosmetics" ADD CONSTRAINT "user_profile_cosmetics_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_showcase" ADD CONSTRAINT "user_showcase_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_streaks" ADD CONSTRAINT "user_streaks_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "xp_entries" ADD CONSTRAINT "xp_entries_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_user_dedupe_uq" ON "notifications" USING btree ("user_id","dedupe_key");--> statement-breakpoint
CREATE INDEX "notifications_user_created_idx" ON "notifications" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "push_subscriptions_endpoint_uq" ON "push_subscriptions" USING btree ("endpoint");--> statement-breakpoint
CREATE INDEX "push_subscriptions_user_idx" ON "push_subscriptions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_main_sport_user_idx" ON "user_main_sport" USING btree ("user_id","set_at");--> statement-breakpoint
CREATE INDEX "user_missions_user_status_idx" ON "user_missions" USING btree ("user_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "user_missions_active_slot_uq" ON "user_missions" USING btree ("user_id","slot") WHERE "user_missions"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "user_showcase_slot_uq" ON "user_showcase" USING btree ("user_id","slot");--> statement-breakpoint
CREATE UNIQUE INDEX "xp_entries_user_dedupe_uq" ON "xp_entries" USING btree ("user_id","dedupe_key");--> statement-breakpoint
CREATE INDEX "xp_entries_user_day_idx" ON "xp_entries" USING btree ("user_id","reason","day");--> statement-breakpoint
CREATE INDEX "xp_entries_created_idx" ON "xp_entries" USING btree ("created_at");