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
CREATE TABLE "user_showcase" (
	"user_id" text NOT NULL,
	"achievement_id" text NOT NULL,
	"slot" integer NOT NULL,
	"pinned_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_showcase_user_id_achievement_id_pk" PRIMARY KEY("user_id","achievement_id")
);
--> statement-breakpoint
ALTER TABLE "user_cosmetic_grants" ADD CONSTRAINT "user_cosmetic_grants_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_showcase" ADD CONSTRAINT "user_showcase_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "user_showcase_slot_uq" ON "user_showcase" USING btree ("user_id","slot");--> statement-breakpoint
CREATE INDEX "xp_entries_created_idx" ON "xp_entries" USING btree ("created_at");