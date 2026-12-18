CREATE TABLE "beta_codes" (
	"id" text PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"label" text,
	"max_uses" integer,
	"uses" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "beta_codes_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "beta_redemptions" (
	"id" text PRIMARY KEY NOT NULL,
	"code_id" text NOT NULL,
	"user_id" text NOT NULL,
	"redeemed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "beta_waitlist" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"invited_code_id" text
);
--> statement-breakpoint
ALTER TABLE "beta_redemptions" ADD CONSTRAINT "beta_redemptions_code_id_beta_codes_id_fk" FOREIGN KEY ("code_id") REFERENCES "public"."beta_codes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "beta_redemptions" ADD CONSTRAINT "beta_redemptions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "beta_waitlist" ADD CONSTRAINT "beta_waitlist_invited_code_id_beta_codes_id_fk" FOREIGN KEY ("invited_code_id") REFERENCES "public"."beta_codes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "beta_redemptions_user_uq" ON "beta_redemptions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "beta_redemptions_code_idx" ON "beta_redemptions" USING btree ("code_id");--> statement-breakpoint
CREATE UNIQUE INDEX "beta_waitlist_email_uq" ON "beta_waitlist" USING btree ("email");