ALTER TABLE "parkings" ADD COLUMN "status" "ContentStatus" DEFAULT 'visible' NOT NULL;--> statement-breakpoint
ALTER TABLE "parkings" ADD COLUMN "moderatedById" text;--> statement-breakpoint
ALTER TABLE "parkings" ADD COLUMN "moderatedByRole" "Role";--> statement-breakpoint
ALTER TABLE "parkings" ADD COLUMN "moderatedAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "parkings" ADD COLUMN "moderationReason" "ContentReportReason";--> statement-breakpoint
ALTER TABLE "parkings" ADD COLUMN "moderationNote" varchar(500);--> statement-breakpoint
ALTER TABLE "parkings" ADD CONSTRAINT "parkings_moderatedById_users_id_fk" FOREIGN KEY ("moderatedById") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "parkings" ADD CONSTRAINT "parkings_status_check" CHECK ("parkings"."status" IN ('visible', 'to_verify'));--> statement-breakpoint
ALTER TABLE "parkings" ADD CONSTRAINT "parkings_moderation_check" CHECK (("parkings"."status" = 'to_verify'
          AND "parkings"."moderatedByRole" IS NOT NULL
          AND "parkings"."moderatedAt" IS NOT NULL
          AND "parkings"."moderationReason" IS NOT NULL)
        OR ("parkings"."status" = 'visible'
          AND "parkings"."moderatedById" IS NULL
          AND "parkings"."moderatedByRole" IS NULL
          AND "parkings"."moderatedAt" IS NULL
          AND "parkings"."moderationReason" IS NULL
          AND "parkings"."moderationNote" IS NULL));