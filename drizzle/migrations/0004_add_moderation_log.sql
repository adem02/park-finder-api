CREATE TABLE "moderation_log" (
	"id" text PRIMARY KEY NOT NULL,
	"actor" text NOT NULL,
	"actorRole" text NOT NULL,
	"action" text NOT NULL,
	"targetType" text NOT NULL,
	"targetId" text NOT NULL,
	"reason" text,
	"metadata" jsonb,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "moderation_log_createdAt_idx" ON "moderation_log" USING btree ("createdAt" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "moderation_log_actor_idx" ON "moderation_log" USING btree ("actor");--> statement-breakpoint
CREATE INDEX "moderation_log_target_idx" ON "moderation_log" USING btree ("targetType","targetId");--> statement-breakpoint
-- Append-only audit log: no UPDATE ever; DELETE only during the yearly purge, which runs
-- `SET LOCAL placegratos.purge = 'on'` in its transaction. This stops a bug in the API, not someone
-- who already holds the database credentials. TRUNCATE (test resets) fires no row trigger.
CREATE FUNCTION moderation_log_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('placegratos.purge', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'moderation_log is append-only: % refused', TG_OP;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER moderation_log_append_only
BEFORE UPDATE OR DELETE ON "moderation_log"
FOR EACH ROW EXECUTE FUNCTION moderation_log_append_only();
