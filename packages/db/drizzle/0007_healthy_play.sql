CREATE TABLE "user_activity_days" (
	"user_id" text NOT NULL,
	"day_id" text NOT NULL,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"active_seconds" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "user_activity_days_user_id_day_id_pk" PRIMARY KEY("user_id","day_id")
);
--> statement-breakpoint
CREATE TABLE "user_play_settings" (
	"user_id" text PRIMARY KEY NOT NULL,
	"daily_bet_limit" integer,
	"reminder_minutes" integer,
	"break_until" timestamp with time zone,
	"reminder_dismissed_day" text,
	"reality_check_day" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_activity_days" ADD CONSTRAINT "user_activity_days_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_play_settings" ADD CONSTRAINT "user_play_settings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;