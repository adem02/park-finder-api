import {
  CONTENT_ITEM_REPORT_REASONS,
  PARKING_REPORT_REASONS,
  REPORT_DETAILS_MAX_LENGTH,
  SYSTEM_REPORT_REASON,
} from '../constants/content-report.constants';
import { SYSTEM_USER } from '../constants/user.constants';
import { CannotReportOwnContentException } from '../exceptions/CannotReportOwnContent.exception';
import { InvalidContentReportException } from '../exceptions/InvalidContentReport.exception';
import {
  ContentReportReason,
  ContentReportStatus,
  ContentReportTarget,
} from '../types/content-report.types';

interface FileParams {
  id: string;
  reporterId: string;
  /** Who posted the reported content: nobody reports their own. */
  authorId: string;
  target: ContentReportTarget;
  reason: string;
  details?: string;
  at: Date;
}

/**
 * Someone tells the moderation team that a parking, a comment or a photo has a problem.
 * Earns no points. Never hides anything by itself: only a human decision does.
 */
export class ContentReport {
  private constructor(
    readonly id: string,
    readonly reporterId: string,
    readonly target: ContentReportTarget,
    readonly reason: ContentReportReason,
    readonly details: string | null,
    readonly status: ContentReportStatus,
    readonly createdAt: Date,
  ) {}

  static file(params: FileParams): ContentReport {
    if (params.reporterId === params.authorId) {
      throw new CannotReportOwnContentException();
    }
    const reason = ContentReport.reasonFor(params.target, params.reason);
    const details = ContentReport.normalizeDetails(params.details);
    if (reason === 'other' && !details) {
      throw new InvalidContentReportException(
        'Say what the problem is when choosing "other".',
      );
    }

    return new ContentReport(
      params.id,
      params.reporterId,
      params.target,
      reason,
      details,
      'pending',
      params.at,
    );
  }

  /** The PlaceGratos account reports a parking that a vote just took to -5 or less. */
  static downvotedParking(params: {
    id: string;
    parkingId: string;
    at: Date;
  }): ContentReport {
    return new ContentReport(
      params.id,
      SYSTEM_USER.id,
      { kind: 'parking', parkingId: params.parkingId },
      SYSTEM_REPORT_REASON,
      null,
      'pending',
      params.at,
    );
  }

  private static reasonFor(
    target: ContentReportTarget,
    reason: string,
  ): ContentReportReason {
    const allowed: readonly string[] =
      target.kind === 'parking'
        ? PARKING_REPORT_REASONS
        : CONTENT_ITEM_REPORT_REASONS;
    if (!allowed.includes(reason)) {
      throw new InvalidContentReportException(
        `"${reason}" is not a reason to report a ${target.kind}.`,
      );
    }

    return reason as ContentReportReason;
  }

  private static normalizeDetails(details: string | undefined): string | null {
    const trimmed = details?.trim();
    if (!trimmed) return null;
    if (trimmed.length > REPORT_DETAILS_MAX_LENGTH) {
      throw new InvalidContentReportException(
        `Details must be at most ${REPORT_DETAILS_MAX_LENGTH} characters long.`,
      );
    }

    return trimmed;
  }
}
