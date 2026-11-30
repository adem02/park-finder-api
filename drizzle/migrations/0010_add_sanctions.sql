CREATE TYPE "public"."SanctionType" AS ENUM('warning', 'mute');--> statement-breakpoint
CREATE TABLE "sanctions" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"type" "SanctionType" NOT NULL,
	"reason" varchar(500) NOT NULL,
	"startsAt" timestamp with time zone NOT NULL,
	"endsAt" timestamp with time zone,
	"issuedById" text,
	"issuedByRole" "Role" NOT NULL,
	"liftedAt" timestamp with time zone,
	"liftedById" text,
	"liftReason" varchar(500),
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sanctions_warning_has_no_end" CHECK ("sanctions"."type" = 'mute' OR "sanctions"."endsAt" IS NULL),
	CONSTRAINT "sanctions_ends_after_start" CHECK ("sanctions"."endsAt" IS NULL OR "sanctions"."endsAt" > "sanctions"."startsAt")
);
--> statement-breakpoint
ALTER TABLE "sanctions" ADD CONSTRAINT "sanctions_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sanctions" ADD CONSTRAINT "sanctions_issuedById_users_id_fk" FOREIGN KEY ("issuedById") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sanctions" ADD CONSTRAINT "sanctions_liftedById_users_id_fk" FOREIGN KEY ("liftedById") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "sanctions_userId_not_lifted_idx" ON "sanctions" USING btree ("userId") WHERE "sanctions"."liftedAt" IS NULL;