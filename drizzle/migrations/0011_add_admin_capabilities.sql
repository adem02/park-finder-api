CREATE TYPE "public"."Capability" AS ENUM('moderators.manage', 'sanctions.long');--> statement-breakpoint
CREATE TABLE "admin_capabilities" (
	"userId" text NOT NULL,
	"capability" "Capability" NOT NULL,
	"grantedBy" text NOT NULL,
	"grantedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"expiresAt" timestamp with time zone,
	CONSTRAINT "admin_capabilities_userId_capability_pk" PRIMARY KEY("userId","capability")
);
--> statement-breakpoint
ALTER TABLE "admin_capabilities" ADD CONSTRAINT "admin_capabilities_userId_user_roles_userId_fk" FOREIGN KEY ("userId") REFERENCES "public"."user_roles"("userId") ON DELETE cascade ON UPDATE cascade;