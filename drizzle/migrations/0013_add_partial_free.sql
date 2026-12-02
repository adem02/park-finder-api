CREATE TYPE "public"."ParkingPricing" AS ENUM('free', 'partial');--> statement-breakpoint
ALTER TABLE "parkings" ADD COLUMN "pricing" "ParkingPricing" DEFAULT 'free' NOT NULL;--> statement-breakpoint
ALTER TABLE "parkings" ADD COLUMN "freeFirstMinutes" integer;--> statement-breakpoint
ALTER TABLE "parkings" ADD COLUMN "maxStayMinutes" integer;--> statement-breakpoint
ALTER TABLE "parkings" ADD COLUMN "discRequired" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "parkings" ADD COLUMN "freeWindows" jsonb;--> statement-breakpoint
ALTER TABLE "parkings" ADD CONSTRAINT "parkings_free_without_conditions" CHECK ("parkings"."pricing" = 'partial' OR ("parkings"."freeFirstMinutes" IS NULL AND "parkings"."maxStayMinutes" IS NULL AND "parkings"."discRequired" = false AND "parkings"."freeWindows" IS NULL));