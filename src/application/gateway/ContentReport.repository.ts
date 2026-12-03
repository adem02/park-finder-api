import { ContentReport } from '../../domain/entities/ContentReport';
import type {
  ContentReportReason,
  ContentReportTarget,
  ReportQueueScope,
} from '../../domain/types/content-report.types';
import type { RoleName } from '../../domain/types/role.types';
import type { RoleVO } from '../../domain/value-objects/Role.vo';

/** The author of a reported content, with the rank that decides who may handle it. */
export interface ReportedContentAuthor {
  id: string;
  username: string;
  role: RoleVO;
}

export interface PendingReport {
  id: string;
  reason: ContentReportReason;
  details: string | null;
  reportedAt: Date;
  /** The team sees the pseudonym, never the email (decisions.md, PR 4). */
  reporter: { id: string; username: string };
}

/**
 * One line of the moderation queue: a content and all its pending reports. A read model: built
 * for display, never changed and saved back.
 */
export interface ReportedContent {
  target: ContentReportTarget;
  parkingName: string;
  /** What was reported, read live (no copy is kept): the comment text, or the photo. */
  commentContent: string | null;
  photoUrl: string | null;
  author: ReportedContentAuthor;
  oldestReportedAt: Date;
  /** Oldest first. */
  reports: PendingReport[];
}

/** Keyset position in the queue: the content's oldest pending report, then the content itself. */
export interface ReportQueueCursor {
  oldestReportedAt: Date;
  parkingId: string;
  commentId: string | null;
  photoId: string | null;
}

export interface ContentReportRepository {
  /**
   * Stores a new report. False when this reporter already has a pending report on this target
   * (nothing is stored): the database settles concurrent attempts.
   */
  file(report: ContentReport): Promise<boolean>;

  /**
   * The contents with pending reports whose author's role is in the scope, the one with the
   * oldest pending report first, after the cursor.
   */
  findQueue(
    scope: ReportQueueScope,
    cursor: ReportQueueCursor | null,
    limit: number,
  ): Promise<ReportedContent[]>;

  /** How many contents with pending reports have an author whose role is in these roles. */
  countPendingContents(authorRoles: readonly RoleName[]): Promise<number>;

  /** The distinct contents these reports are about (whatever their status), with their author. */
  findTargetsOf(reportIds: readonly string[]): Promise<
    {
      target: ContentReportTarget;
      author: { id: string; role: RoleVO };
    }[]
  >;

  /**
   * Closes every pending report on this target as handled ("actioned"): an action on a content
   * settles all its reports (docs/moderation-domain.md, section 3). Returns how many were closed.
   */
  closePending(
    target: ContentReportTarget,
    handledBy: string,
    at: Date,
  ): Promise<number>;

  /**
   * Dismisses those of these reports that are still pending and about this target, in one
   * conditional write. Returns the ids actually dismissed: empty when someone else got there first.
   */
  dismiss(
    target: ContentReportTarget,
    reportIds: readonly string[],
    handledBy: string,
    at: Date,
  ): Promise<string[]>;
}
