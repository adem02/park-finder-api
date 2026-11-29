CREATE TYPE "public"."ContentReportReason" AS ENUM('paying', 'private_access', 'not_exists', 'wrong_info', 'dangerous', 'other', 'inappropriate', 'personal_data', 'spam', 'downvoted');--> statement-breakpoint
CREATE TYPE "public"."ContentReportStatus" AS ENUM('pending', 'dismissed', 'actioned');--> statement-breakpoint
CREATE TABLE "content_reports" (
	"id" text PRIMARY KEY NOT NULL,
	"reporterId" text NOT NULL,
	"parkingId" text NOT NULL,
	"commentId" text,
	"photoId" text,
	"reason" "ContentReportReason" NOT NULL,
	"details" varchar(300),
	"status" "ContentReportStatus" DEFAULT 'pending' NOT NULL,
	"handledById" text,
	"handledAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "content_reports_one_target" CHECK (num_nonnulls("content_reports"."commentId", "content_reports"."photoId") <= 1)
);
--> statement-breakpoint
ALTER TABLE "content_reports" ADD CONSTRAINT "content_reports_reporterId_users_id_fk" FOREIGN KEY ("reporterId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "content_reports" ADD CONSTRAINT "content_reports_parkingId_parkings_id_fk" FOREIGN KEY ("parkingId") REFERENCES "public"."parkings"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "content_reports" ADD CONSTRAINT "content_reports_commentId_comments_id_fk" FOREIGN KEY ("commentId") REFERENCES "public"."comments"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "content_reports" ADD CONSTRAINT "content_reports_photoId_parking_photos_id_fk" FOREIGN KEY ("photoId") REFERENCES "public"."parking_photos"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "content_reports" ADD CONSTRAINT "content_reports_handledById_users_id_fk" FOREIGN KEY ("handledById") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "content_reports_one_pending_per_reporter_idx" ON "content_reports" USING btree ("reporterId","parkingId",coalesce("commentId", ''),coalesce("photoId", '')) WHERE "content_reports"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "content_reports_pending_idx" ON "content_reports" USING btree ("createdAt") WHERE "content_reports"."status" = 'pending';