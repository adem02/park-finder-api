import { Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import type {
  ContentReportRepository,
  PendingReport,
  ReportedContent,
  ReportQueueCursor,
} from '../../../application/gateway';
import { ContentReport } from '../../../domain/entities/ContentReport';
import type {
  ContentReportReason,
  ContentReportTarget,
  ReportQueueScope,
} from '../../../domain/types/content-report.types';
import type { RoleName } from '../../../domain/types/role.types';
import { RoleVO } from '../../../domain/value-objects/Role.vo';
import { DrizzleService } from '../drizzle/Drizzle.service';
import {
  comments,
  contentReports,
  parkingPhotos,
  parkings,
} from '../drizzle/schema';

interface ContentRow extends Record<string, unknown> {
  parkingId: string;
  commentId: string | null;
  photoId: string | null;
  authorId: string;
  authorUsername: string;
  authorRole: string | null;
  oldestReportedAt: Date;
}

interface ReportRow extends Record<string, unknown> {
  id: string;
  parkingId: string;
  commentId: string | null;
  photoId: string | null;
  reason: ContentReportReason;
  details: string | null;
  createdAt: Date;
  reporterId: string;
  reporterUsername: string;
}

interface TargetRow extends Record<string, unknown> {
  parkingId: string;
  commentId: string | null;
  photoId: string | null;
  authorId: string;
  authorRole: string | null;
}

/** The author of a reported content: the comment's, the photo's, or else the parking's. */
const AUTHOR_ID = sql`coalesce(c."authorId", ph."addedById", p."addedById")`;

/** A plain user has no user_roles row. */
const AUTHOR_ROLE_IN = (roles: readonly RoleName[]): SQL =>
  sql`coalesce(ur.role::text, 'user') IN (${sql.join(
    roles.map((role) => sql`${role}`),
    sql`, `,
  )})`;

const keyOf = (row: {
  parkingId: string;
  commentId: string | null;
  photoId: string | null;
}) => `${row.parkingId}|${row.commentId ?? ''}|${row.photoId ?? ''}`;

const targetOf = (row: {
  parkingId: string;
  commentId: string | null;
  photoId: string | null;
}): ContentReportTarget => {
  if (row.commentId) {
    return {
      kind: 'comment',
      parkingId: row.parkingId,
      commentId: row.commentId,
    };
  }
  if (row.photoId) {
    return { kind: 'photo', parkingId: row.parkingId, photoId: row.photoId };
  }
  return { kind: 'parking', parkingId: row.parkingId };
};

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

  async findQueue(
    scope: ReportQueueScope,
    cursor: ReportQueueCursor | null,
    limit: number,
  ): Promise<ReportedContent[]> {
    const roles = [
      ...scope.actionableAuthorRoles,
      ...scope.readOnlyAuthorRoles,
    ];
    if (roles.length === 0 || limit <= 0) return [];

    const after = cursor
      ? sql`AND (g."oldestReportedAt", g."parkingId", coalesce(g."commentId", ''), coalesce(g."photoId", ''))
              > (${cursor.oldestReportedAt.toISOString()}::timestamptz, ${cursor.parkingId}, ${cursor.commentId ?? ''}, ${cursor.photoId ?? ''})`
      : sql``;
    const { rows } = await this.drizzleService.db.execute<ContentRow>(sql`
      SELECT g.*, u.username AS "authorUsername", ur.role AS "authorRole"
      FROM (${this.pendingContents()}) g
      JOIN users u ON u.id = g."authorId"
      LEFT JOIN user_roles ur ON ur."userId" = g."authorId"
      WHERE ${AUTHOR_ROLE_IN(roles)}
      ${after}
      ORDER BY g."oldestReportedAt", g."parkingId", coalesce(g."commentId", ''), coalesce(g."photoId", '')
      LIMIT ${limit}
    `);
    if (rows.length === 0) return [];

    const [reportsByContent, details] = await Promise.all([
      this.pendingReportsOf(rows),
      this.detailsOf(rows),
    ]);

    // A report dismissed between the two queries can leave a content with nothing pending: skip it.
    return rows.flatMap((row): ReportedContent[] => {
      const reports = reportsByContent.get(keyOf(row)) ?? [];
      if (reports.length === 0) return [];
      return [
        {
          target: targetOf(row),
          parkingName: details.parkingNames.get(row.parkingId) ?? '',
          commentContent: row.commentId
            ? (details.commentContents.get(row.commentId) ?? null)
            : null,
          photoUrl: row.photoId
            ? (details.photoUrls.get(row.photoId) ?? null)
            : null,
          author: {
            id: row.authorId,
            username: row.authorUsername,
            role: RoleVO.create(row.authorRole),
          },
          oldestReportedAt: new Date(row.oldestReportedAt),
          reports,
        },
      ];
    });
  }

  async countPendingContents(
    authorRoles: readonly RoleName[],
  ): Promise<number> {
    if (authorRoles.length === 0) return 0;

    const { rows } = await this.drizzleService.db.execute<{
      count: number;
    }>(sql`
      SELECT count(*)::int AS count
      FROM (${this.pendingContents()}) g
      LEFT JOIN user_roles ur ON ur."userId" = g."authorId"
      WHERE ${AUTHOR_ROLE_IN(authorRoles)}
    `);
    return rows[0]?.count ?? 0;
  }

  async findTargetsOf(reportIds: readonly string[]): Promise<
    {
      target: ContentReportTarget;
      author: { id: string; role: RoleVO };
    }[]
  > {
    if (reportIds.length === 0) return [];

    const { rows } = await this.drizzleService.db.execute<TargetRow>(sql`
      SELECT DISTINCT cr."parkingId", cr."commentId", cr."photoId",
             ${AUTHOR_ID} AS "authorId", ur.role AS "authorRole"
      FROM content_reports cr
      JOIN parkings p ON p.id = cr."parkingId"
      LEFT JOIN comments c ON c.id = cr."commentId"
      LEFT JOIN parking_photos ph ON ph.id = cr."photoId"
      LEFT JOIN user_roles ur ON ur."userId" = ${AUTHOR_ID}
      WHERE cr.id IN (${sql.join(
        reportIds.map((id) => sql`${id}`),
        sql`, `,
      )})
    `);
    return rows.map((row) => ({
      target: targetOf(row),
      author: { id: row.authorId, role: RoleVO.create(row.authorRole) },
    }));
  }

  async dismiss(
    target: ContentReportTarget,
    reportIds: readonly string[],
    handledBy: string,
    at: Date,
  ): Promise<string[]> {
    if (reportIds.length === 0) return [];

    const dismissed = await this.drizzleService.db
      .update(contentReports)
      .set({ status: 'dismissed', handledById: handledBy, handledAt: at })
      .where(
        and(
          inArray(contentReports.id, [...reportIds]),
          // The conditional write: a report someone else already handled is left alone.
          eq(contentReports.status, 'pending'),
          this.isAbout(target),
        ),
      )
      .returning({ id: contentReports.id });

    return dismissed.map(({ id }) => id);
  }

  async closePending(
    target: ContentReportTarget,
    handledBy: string,
    at: Date,
  ): Promise<number> {
    const closed = await this.drizzleService.db
      .update(contentReports)
      .set({ status: 'actioned', handledById: handledBy, handledAt: at })
      .where(and(eq(contentReports.status, 'pending'), this.isAbout(target)))
      .returning({ id: contentReports.id });
    return closed.length;
  }

  /** The reports about exactly this target (a parking's reports are not its comments'). */
  private isAbout(target: ContentReportTarget): SQL | undefined {
    return and(
      eq(contentReports.parkingId, target.parkingId),
      target.kind === 'comment'
        ? eq(contentReports.commentId, target.commentId)
        : isNull(contentReports.commentId),
      target.kind === 'photo'
        ? eq(contentReports.photoId, target.photoId)
        : isNull(contentReports.photoId),
    );
  }

  /** One row per content with pending reports: its author and its oldest pending report. */
  private pendingContents(): SQL {
    // Milliseconds, like the JavaScript dates the cursor carries: the keyset compares equal values.
    return sql`
      SELECT cr."parkingId", cr."commentId", cr."photoId",
             ${AUTHOR_ID} AS "authorId",
             min(date_trunc('milliseconds', cr."createdAt")) AS "oldestReportedAt"
      FROM content_reports cr
      JOIN parkings p ON p.id = cr."parkingId"
      LEFT JOIN comments c ON c.id = cr."commentId"
      LEFT JOIN parking_photos ph ON ph.id = cr."photoId"
      WHERE cr.status = 'pending'
      GROUP BY cr."parkingId", cr."commentId", cr."photoId", ${AUTHOR_ID}
    `;
  }

  private async pendingReportsOf(
    contents: readonly ContentRow[],
  ): Promise<Map<string, PendingReport[]>> {
    const keys = contents.map(
      (row) =>
        sql`(${row.parkingId}, ${row.commentId ?? ''}, ${row.photoId ?? ''})`,
    );
    const { rows } = await this.drizzleService.db.execute<ReportRow>(sql`
      SELECT cr.id, cr."parkingId", cr."commentId", cr."photoId", cr.reason, cr.details,
             cr."createdAt", u.id AS "reporterId", u.username AS "reporterUsername"
      FROM content_reports cr
      JOIN users u ON u.id = cr."reporterId"
      WHERE cr.status = 'pending'
        AND (cr."parkingId", coalesce(cr."commentId", ''), coalesce(cr."photoId", ''))
            IN (${sql.join(keys, sql`, `)})
      ORDER BY cr."createdAt", cr.id
    `);

    const byContent = new Map<string, PendingReport[]>();
    for (const row of rows) {
      const list = byContent.get(keyOf(row)) ?? [];
      list.push({
        id: row.id,
        reason: row.reason,
        details: row.details,
        reportedAt: new Date(row.createdAt),
        reporter: { id: row.reporterId, username: row.reporterUsername },
      });
      byContent.set(keyOf(row), list);
    }
    return byContent;
  }

  private async detailsOf(contents: readonly ContentRow[]) {
    const { db } = this.drizzleService;
    const parkingIds = [...new Set(contents.map((row) => row.parkingId))];
    const commentIds = contents.flatMap((row) =>
      row.commentId ? [row.commentId] : [],
    );
    const photoIds = contents.flatMap((row) =>
      row.photoId ? [row.photoId] : [],
    );

    const noRows = Promise.resolve([] as { id: string; value: string }[]);
    const [parkingRows, commentRows, photoRows] = await Promise.all([
      db
        .select({ id: parkings.id, value: parkings.name })
        .from(parkings)
        .where(inArray(parkings.id, parkingIds)),
      commentIds.length > 0
        ? db
            .select({ id: comments.id, value: comments.content })
            .from(comments)
            .where(inArray(comments.id, commentIds))
        : noRows,
      photoIds.length > 0
        ? db
            .select({ id: parkingPhotos.id, value: parkingPhotos.url })
            .from(parkingPhotos)
            .where(inArray(parkingPhotos.id, photoIds))
        : noRows,
    ]);
    const toMap = (rows: { id: string; value: string }[]) =>
      new Map(rows.map((row) => [row.id, row.value]));

    return {
      parkingNames: toMap(parkingRows),
      commentContents: toMap(commentRows),
      photoUrls: toMap(photoRows),
    };
  }
}
