import {
  CONTENT_ITEM_REPORT_REASONS,
  CONTENT_REPORT_STATUSES,
  PARKING_REPORT_REASONS,
  SYSTEM_REPORT_REASON,
} from '../constants/content-report.constants';

export type ParkingReportReason = (typeof PARKING_REPORT_REASONS)[number];

export type ContentItemReportReason =
  (typeof CONTENT_ITEM_REPORT_REASONS)[number];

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
