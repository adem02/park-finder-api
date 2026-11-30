import { Injectable } from '@nestjs/common';
import {
  aliasedTable,
  and,
  asc,
  eq,
  gt,
  inArray,
  isNull,
  or,
  sql,
} from 'drizzle-orm';
import type {
  ActiveMuteItem,
  ModerationOverviewRepository,
  OverviewItem,
  OverviewPerson,
  ParkingModerationOverview,
  PendingReport,
} from '../../../application/gateway';
import type {
  ContentReportReason,
  ContentReportTarget,
} from '../../../domain/types/content-report.types';
import type { StoredRole } from '../../../domain/types/role.types';
import { RoleVO } from '../../../domain/value-objects/Role.vo';
import { DrizzleService } from '../drizzle/Drizzle.service';
import {
  comments,
  contentReports,
  parkingPhotos,
  parkings,
  sanctions,
  userRoles,
  users,
} from '../drizzle/schema';
import { ModerationDecisionMapper } from '../mapper/ModerationDecision.mapper';
import { SanctionMapper } from '../mapper/Sanction.mapper';

const personOf = (
  user: { id: string; username: string },
  role: StoredRole | null,
): OverviewPerson => ({
  id: user.id,
  username: user.username,
  role: RoleVO.create(role),
});

/** The key of a target, to put each pending report next to its content. */
const keyOf = (commentId: string | null, photoId: string | null) =>
  commentId ? `comment:${commentId}` : photoId ? `photo:${photoId}` : 'parking';

const people = aliasedTable(users, 'people');

@Injectable()
export class DrizzleModerationOverviewRepository implements ModerationOverviewRepository {
  constructor(private readonly drizzleService: DrizzleService) {}

  async findForParking(
    parkingId: string,
  ): Promise<ParkingModerationOverview | null> {
    const { db } = this.drizzleService;
    const [parkingRow] = await db
      .select({ parking: parkings, author: users, role: userRoles.role })
      .from(parkings)
      .innerJoin(users, eq(users.id, parkings.addedById))
      .leftJoin(userRoles, eq(userRoles.userId, users.id))
      .where(eq(parkings.id, parkingId))
      .limit(1);
    if (!parkingRow) return null;

    const [commentRows, photoRows, reportRows] = await Promise.all([
      db
        .select({ comment: comments, author: users, role: userRoles.role })
        .from(comments)
        .innerJoin(users, eq(users.id, comments.authorId))
        .leftJoin(userRoles, eq(userRoles.userId, users.id))
        .where(eq(comments.parkingId, parkingId))
        .orderBy(asc(comments.createdAt), asc(comments.id)),
      db
        .select({ photo: parkingPhotos, author: users, role: userRoles.role })
        .from(parkingPhotos)
        .innerJoin(users, eq(users.id, parkingPhotos.addedById))
        .leftJoin(userRoles, eq(userRoles.userId, users.id))
        .where(eq(parkingPhotos.parkingId, parkingId))
        .orderBy(asc(parkingPhotos.createdAt), asc(parkingPhotos.id)),
      db
        .select({ report: contentReports, reporter: users })
        .from(contentReports)
        .innerJoin(users, eq(users.id, contentReports.reporterId))
        .where(
          and(
            eq(contentReports.parkingId, parkingId),
            eq(contentReports.status, 'pending'),
          ),
        )
        .orderBy(asc(contentReports.createdAt), asc(contentReports.id)),
    ]);

    const reportsByTarget = new Map<string, PendingReport[]>();
    for (const { report, reporter } of reportRows) {
      const key = keyOf(report.commentId, report.photoId);
      const list = reportsByTarget.get(key) ?? [];
      list.push({
        id: report.id,
        // The column's enum lists every report reason (see the schema): narrowed here.
        reason: report.reason as ContentReportReason,
        details: report.details,
        reportedAt: report.createdAt,
        reporter: { id: reporter.id, username: reporter.username },
      });
      reportsByTarget.set(key, list);
    }

    const deciderIds = [
      parkingRow.parking.moderatedById,
      ...commentRows.map((row) => row.comment.moderatedById),
      ...photoRows.map((row) => row.photo.moderatedById),
    ].filter((id): id is string => id !== null);
    const deciders =
      deciderIds.length > 0
        ? await db
            .select({ id: users.id, username: users.username })
            .from(users)
            .where(inArray(users.id, [...new Set(deciderIds)]))
        : [];
    const deciderName = new Map(deciders.map((row) => [row.id, row.username]));

    const item = (
      target: ContentReportTarget,
      author: OverviewPerson,
      row: Parameters<typeof ModerationDecisionMapper.toDomain>[0],
    ): OverviewItem => ({
      target,
      author,
      decision: ModerationDecisionMapper.toDomain(row),
      deciderUsername: row.moderatedById
        ? (deciderName.get(row.moderatedById) ?? null)
        : null,
      pendingReports:
        reportsByTarget.get(
          keyOf(
            target.kind === 'comment' ? target.commentId : null,
            target.kind === 'photo' ? target.photoId : null,
          ),
        ) ?? [],
    });

    return {
      parking: item(
        { kind: 'parking', parkingId },
        personOf(parkingRow.author, parkingRow.role),
        parkingRow.parking,
      ),
      comments: commentRows.map((row) =>
        item(
          { kind: 'comment', parkingId, commentId: row.comment.id },
          personOf(row.author, row.role),
          row.comment,
        ),
      ),
      photos: photoRows.map((row) =>
        item(
          { kind: 'photo', parkingId, photoId: row.photo.id },
          personOf(row.author, row.role),
          row.photo,
        ),
      ),
    };
  }

  async findActiveMutes(now: Date): Promise<ActiveMuteItem[]> {
    const { db } = this.drizzleService;
    const rows = await db
      .select({
        sanction: sanctions,
        personId: people.id,
        personUsername: people.username,
        role: userRoles.role,
      })
      .from(sanctions)
      .innerJoin(people, eq(people.id, sanctions.userId))
      .leftJoin(userRoles, eq(userRoles.userId, people.id))
      .where(
        and(
          eq(sanctions.type, 'mute'),
          isNull(sanctions.liftedAt),
          or(isNull(sanctions.endsAt), gt(sanctions.endsAt, now)),
        ),
      )
      .orderBy(sql`${sanctions.endsAt} ASC NULLS LAST`, asc(sanctions.id));

    // Issuers in a second query: two aliases of users in one select defeat Drizzle's typing.
    const issuerIds = [
      ...new Set(
        rows
          .map((row) => row.sanction.issuedById)
          .filter((id): id is string => id !== null),
      ),
    ];
    const issuerRows =
      issuerIds.length > 0
        ? await db
            .select({ id: users.id, username: users.username })
            .from(users)
            .where(inArray(users.id, issuerIds))
        : [];
    const issuerName = new Map(issuerRows.map((row) => [row.id, row.username]));

    return rows.map((row) => ({
      sanction: SanctionMapper.toDomain(row.sanction),
      person: personOf(
        { id: row.personId, username: row.personUsername },
        row.role,
      ),
      issuerUsername: row.sanction.issuedById
        ? (issuerName.get(row.sanction.issuedById) ?? null)
        : null,
    }));
  }
}
