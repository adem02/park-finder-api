CREATE TYPE "public"."Role" AS ENUM('moderator', 'admin', 'super_admin');--> statement-breakpoint
CREATE TABLE "user_roles" (
	"userId" text PRIMARY KEY NOT NULL,
	"role" "Role" NOT NULL,
	"grantedBy" text NOT NULL,
	"grantedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_roles_super_admin_granted_by_github" CHECK ("user_roles"."role" <> 'super_admin' OR "user_roles"."grantedBy" LIKE 'github:%')
);
--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE cascade;