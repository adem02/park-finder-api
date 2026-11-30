import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import type { ReportQueueCursor } from '../../../application/gateway';
import type {
  ListReportQueueResponse,
  ReportQueueItem,
} from '../../../application/moderation/ListReportQueue.use-case';
import {
  REPORT_QUEUE_DEFAULT_LIMIT,
  REPORT_QUEUE_MAX_LIMIT,
} from '../../../domain/constants/content-report.constants';
import { SYSTEM_USER } from '../../../domain/constants/user.constants';
import type {
  ContentReportReason,
  ReportQueueAccess,
} from '../../../domain/types/content-report.types';
import type { RoleName } from '../../../domain/types/role.types';

/** Opaque to the client: base64url of the keyset position. */
export function encodeReportQueueCursor(cursor: ReportQueueCursor): string {
  return Buffer.from(
    JSON.stringify([
      cursor.oldestReportedAt.toISOString(),
      cursor.parkingId,
      cursor.commentId,
      cursor.photoId,
    ]),
    'utf-8',
  ).toString('base64url');
}

export function decodeReportQueueCursor(
  token: string,
): ReportQueueCursor | null {
  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(token, 'base64url').toString('utf-8'),
    );
    if (!Array.isArray(parsed) || parsed.length !== 4) return null;
    const [iso, parkingId, commentId, photoId] = parsed as unknown[];
    const oldestReportedAt = new Date(typeof iso === 'string' ? iso : '');
    const isId = (value: unknown) =>
      value === null || typeof value === 'string';
    if (
      Number.isNaN(oldestReportedAt.getTime()) ||
      typeof parkingId !== 'string' ||
      !isId(commentId) ||
      !isId(photoId)
    ) {
      return null;
    }
    return {
      oldestReportedAt,
      parkingId,
      commentId: commentId,
      photoId: photoId,
    };
  } catch {
    return null;
  }
}

export class ReportQueueQueryDTO {
  @ApiProperty({
    required: false,
    description: 'nextCursor of the previous page',
  })
  @IsOptional()
  @IsString()
  cursor?: string;

  @ApiProperty({
    required: false,
    default: REPORT_QUEUE_DEFAULT_LIMIT,
    maximum: REPORT_QUEUE_MAX_LIMIT,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(REPORT_QUEUE_MAX_LIMIT)
  limit?: number;
}

class ReportedTargetDTO {
  @ApiProperty({ enum: ['parking', 'comment', 'photo'] })
  readonly kind!: 'parking' | 'comment' | 'photo';

  @ApiProperty()
  readonly parkingId!: string;

  @ApiProperty()
  readonly parkingName!: string;

  @ApiProperty({ type: String, nullable: true })
  readonly commentId!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The reported comment, read live',
  })
  readonly commentContent!: string | null;

  @ApiProperty({ type: String, nullable: true })
  readonly photoId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  readonly photoUrl!: string | null;
}

class ReportedAuthorDTO {
  @ApiProperty()
  readonly id!: string;

  @ApiProperty()
  readonly username!: string;

  @ApiProperty({ enum: ['user', 'moderator', 'admin', 'super_admin'] })
  readonly role!: RoleName;
}

class ReporterDTO {
  @ApiProperty()
  readonly id!: string;

  @ApiProperty({ description: 'Pseudonym only, never the email' })
  readonly username!: string;

  @ApiProperty({
    description: 'Filed by PlaceGratos (parking that fell to -5)',
  })
  readonly isSystem!: boolean;
}

class PendingReportDTO {
  @ApiProperty()
  readonly id!: string;

  @ApiProperty()
  readonly reason!: ContentReportReason;

  @ApiProperty({ type: String, nullable: true })
  readonly details!: string | null;

  @ApiProperty()
  readonly reportedAt!: string;

  @ApiProperty({ type: ReporterDTO })
  readonly reporter!: ReporterDTO;
}

class ReportQueueItemDTO {
  @ApiProperty({ type: ReportedTargetDTO })
  readonly target: ReportedTargetDTO;

  @ApiProperty({ type: ReportedAuthorDTO })
  readonly author: ReportedAuthorDTO;

  @ApiProperty({
    enum: ['actionable', 'read_only'],
    description:
      "read_only: a super-admin's content seen by a super-admin; nobody outranks them, so it is settled outside the queue",
  })
  readonly access: ReportQueueAccess;

  @ApiProperty()
  readonly pendingCount: number;

  @ApiProperty()
  readonly oldestReportedAt: string;

  @ApiProperty({ type: [PendingReportDTO], description: 'Oldest first' })
  readonly reports: PendingReportDTO[];

  constructor(item: ReportQueueItem) {
    const { target } = item;
    this.target = {
      kind: target.kind,
      parkingId: target.parkingId,
      parkingName: item.parkingName,
      commentId: target.kind === 'comment' ? target.commentId : null,
      commentContent: item.commentContent,
      photoId: target.kind === 'photo' ? target.photoId : null,
      photoUrl: item.photoUrl,
    };
    this.author = {
      id: item.author.id,
      username: item.author.username,
      role: item.author.role.name,
    };
    this.access = item.access;
    this.pendingCount = item.reports.length;
    this.oldestReportedAt = item.oldestReportedAt.toISOString();
    this.reports = item.reports.map((report) => ({
      id: report.id,
      reason: report.reason,
      details: report.details,
      reportedAt: report.reportedAt.toISOString(),
      reporter: {
        id: report.reporter.id,
        username: report.reporter.username,
        isSystem: report.reporter.id === SYSTEM_USER.id,
      },
    }));
  }
}

export class ReportQueueOutputDTO {
  @ApiProperty({ type: [ReportQueueItemDTO] })
  readonly items: ReportQueueItemDTO[];

  @ApiProperty({ type: String, nullable: true })
  readonly nextCursor: string | null;

  constructor(response: ListReportQueueResponse) {
    this.items = response.items.map((item) => new ReportQueueItemDTO(item));
    this.nextCursor = response.nextCursor
      ? encodeReportQueueCursor(response.nextCursor)
      : null;
  }
}
