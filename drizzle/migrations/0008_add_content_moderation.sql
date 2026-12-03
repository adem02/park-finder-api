CREATE TYPE "public"."ContentStatus" AS ENUM('visible', 'to_verify', 'hidden');--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "status" "ContentStatus" DEFAULT 'visible' NOT NULL;--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "moderatedById" text;--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "moderatedByRole" "Role";--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "moderatedAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "moderationReason" "ContentReportReason";--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "moderationNote" varchar(500);--> statement-breakpoint
ALTER TABLE "parking_photos" ADD COLUMN "status" "ContentStatus" DEFAULT 'visible' NOT NULL;--> statement-breakpoint
ALTER TABLE "parking_photos" ADD COLUMN "moderatedById" text;--> statement-breakpoint
ALTER TABLE "parking_photos" ADD COLUMN "moderatedByRole" "Role";--> statement-breakpoint
ALTER TABLE "parking_photos" ADD COLUMN "moderatedAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "parking_photos" ADD COLUMN "moderationReason" "ContentReportReason";--> statement-breakpoint
ALTER TABLE "parking_photos" ADD COLUMN "moderationNote" varchar(500);--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_moderatedById_users_id_fk" FOREIGN KEY ("moderatedById") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "parking_photos" ADD CONSTRAINT "parking_photos_moderatedById_users_id_fk" FOREIGN KEY ("moderatedById") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_status_check" CHECK ("comments"."status" IN ('visible', 'hidden'));--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_moderation_check" CHECK (("comments"."status" = 'hidden'
          AND "comments"."moderatedByRole" IS NOT NULL
          AND "comments"."moderatedAt" IS NOT NULL
          AND "comments"."moderationReason" IS NOT NULL)
        OR ("comments"."status" = 'visible'
          AND "comments"."moderatedById" IS NULL
          AND "comments"."moderatedByRole" IS NULL
          AND "comments"."moderatedAt" IS NULL
          AND "comments"."moderationReason" IS NULL
          AND "comments"."moderationNote" IS NULL));--> statement-breakpoint
ALTER TABLE "parking_photos" ADD CONSTRAINT "parking_photos_status_check" CHECK ("parking_photos"."status" IN ('visible', 'hidden'));--> statement-breakpoint
ALTER TABLE "parking_photos" ADD CONSTRAINT "parking_photos_moderation_check" CHECK (("parking_photos"."status" = 'hidden'
          AND "parking_photos"."moderatedByRole" IS NOT NULL
          AND "parking_photos"."moderatedAt" IS NOT NULL
          AND "parking_photos"."moderationReason" IS NOT NULL)
        OR ("parking_photos"."status" = 'visible'
          AND "parking_photos"."moderatedById" IS NULL
          AND "parking_photos"."moderatedByRole" IS NULL
          AND "parking_photos"."moderatedAt" IS NULL
          AND "parking_photos"."moderationReason" IS NULL
          AND "parking_photos"."moderationNote" IS NULL));