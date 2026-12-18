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
CREATE TABLE "user_streaks" (
	"user_id" text PRIMARY KEY NOT NULL,
	"current" integer DEFAULT 0 NOT NULL,
	"longest" integer DEFAULT 0 NOT NULL,
	"freezes" integer DEFAULT 0 NOT NULL,
	"last_day" text,
	"break_from_day" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_main_sport" ADD CONSTRAINT "user_main_sport_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_mission_state" ADD CONSTRAINT "user_mission_state_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_missions" ADD CONSTRAINT "user_missions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_streaks" ADD CONSTRAINT "user_streaks_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_main_sport_user_idx" ON "user_main_sport" USING btree ("user_id","set_at");--> statement-breakpoint
CREATE INDEX "user_missions_user_status_idx" ON "user_missions" USING btree ("user_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "user_missions_active_slot_uq" ON "user_missions" USING btree ("user_id","slot") WHERE "user_missions"."status" = 'active';