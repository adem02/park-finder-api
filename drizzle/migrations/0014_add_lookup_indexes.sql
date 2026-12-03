CREATE INDEX "availability_reports_reportedById_idx" ON "availability_reports" USING btree ("reportedById");--> statement-breakpoint
CREATE INDEX "comments_authorId_idx" ON "comments" USING btree ("authorId");--> statement-breakpoint
CREATE INDEX "parkings_addedById_idx" ON "parkings" USING btree ("addedById");--> statement-breakpoint
CREATE INDEX "votes_votedById_idx" ON "votes" USING btree ("votedById");