import { Injectable } from '@nestjs/common';
import { ContentReportRepository } from '../../../application/gateway';
import { ContentReport } from '../../../domain/entities/ContentReport';
import { DrizzleService } from '../drizzle/Drizzle.service';
import { contentReports } from '../drizzle/schema';

@Injectable()
export class DrizzleContentReportRepository implements ContentReportRepository {
  constructor(private readonly drizzleService: DrizzleService) {}

  async file(report: ContentReport): Promise<boolean> {
    // A system report needs no special case: the PlaceGratos account exists (migration 0007).
    const { target } = report;
    const inserted = await this.drizzleService.db
      .insert(contentReports)
      .values({
        id: report.id,
        reporterId: report.reporterId,
        parkingId: target.parkingId,
        commentId: target.kind === 'comment' ? target.commentId : null,
        photoId: target.kind === 'photo' ? target.photoId : null,
        reason: report.reason,
        details: report.details,
        status: report.status,
        createdAt: report.createdAt,
      })
      // Only the partial unique index can conflict (ids are fresh UUIDs): already pending.
      .onConflictDoNothing()
      .returning({ id: contentReports.id });

    return inserted.length > 0;
  }
}
