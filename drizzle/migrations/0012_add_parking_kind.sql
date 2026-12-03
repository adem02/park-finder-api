CREATE TYPE "public"."ParkingKind" AS ENUM('parking', 'street');--> statement-breakpoint
ALTER TABLE "parkings" ADD COLUMN "kind" "ParkingKind" DEFAULT 'parking' NOT NULL;--> statement-breakpoint
-- Les 3 lieux importés en prod qu'OSM décrit comme stationnement le long de la rue (street_side) ;
-- sans effet ailleurs (ids absents).
UPDATE "parkings" SET "kind" = 'street' WHERE "id" IN ('osm-way-1078961190', 'osm-way-768641463', 'osm-way-933912081');
