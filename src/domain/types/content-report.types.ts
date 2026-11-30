import type { RoleName } from './role.types';
import {
  CONTENT_ITEM_REPORT_REASONS,
  CONTENT_REPORT_STATUSES,
  PARKING_REPORT_REASONS,
  SYSTEM_REPORT_REASON,
} from '../constants/content-report.constants';

export type ParkingReportReason = (typeof PARKING_REPORT_REASONS)[number];

export type ContentItemReportReason =
  (typeof CONTENT_ITEM_REPORT_REASONS)[number];

/** A reason a moderation decision may give: any report reason but the system's own. */
export type ModerationReason = ParkingReportReason | ContentItemReportReason;

export type ContentReportReason =
  | ParkingReportReason
  | ContentItemReportReason
  | typeof SYSTEM_REPORT_REASON;

export type ContentReportStatus = (typeof CONTENT_REPORT_STATUSES)[number];

/** What is reported. A comment or a photo always belongs to a parking, kept for context. */
export type ContentReportTarget =
  | { kind: 'parking'; parkingId: string }
  | { kind: 'comment'; parkingId: string; commentId: string }
  | { kind: 'photo'; parkingId: string; photoId: string };

/**
 * How a reported content shows in someone's queue: `actionable` (they may decide), or `read_only`
 * (a super-admin's content, seen by super-admins: nobody outranks them, rule 2).
 */
export type ReportQueueAccess = 'actionable' | 'read_only';

/**
 * Whose content an actor's queue holds, by the author's role: decided by ModerationPolicy, applied
 * by the repository as a filter (so pagination stays right).
 */
export interface ReportQueueScope {
  readonly actionableAuthorRoles: readonly RoleName[];
  readonly readOnlyAuthorRoles: readonly RoleName[];
}
