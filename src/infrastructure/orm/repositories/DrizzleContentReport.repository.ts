import { Injectable } from '@nestjs/common';
import { ContentReportRepository } from '../../../application/gateway';
import { ContentReport } from '../../../domain/entities/ContentReport';
import { DrizzleService } from '../drizzle/Drizzle.service';
import { contentReports, users } from '../drizzle/schema';
import { SYSTEM_USER } from '../../../domain/constants/user.constants';

@Injectable()
export class DrizzleContentReportRepository implements ContentReportRepository {
  constructor(private readonly drizzleService: DrizzleService) {}

  async file(report: ContentReport): Promise<boolean> {
    if (report.reporterId === SYSTEM_USER.id) {
      // The PlaceGratos account only exists once parkings were imported (or an account deleted):
      // create it if needed, as the import script and account deletion do.
      await this.drizzleService.db
        .insert(users)
        .values({ ...SYSTEM_USER, email: null })
        .onConflictDoNothing({ target: users.id });
    }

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
