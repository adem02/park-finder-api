import { CONTENT_ITEM_REPORT_REASONS } from '../../../domain/constants/content-report.constants';
import type { ContentItemReportReason } from '../../../domain/types/content-report.types';
import type { StoredRole } from '../../../domain/types/role.types';
import { ModerationDecisionVO } from '../../../domain/value-objects/ModerationDecision.vo';

/** The moderation columns shared by comments and parking_photos (schema: moderationColumns). */
export interface ModerationColumns {
  status: string;
  moderatedById: string | null;
  moderatedByRole: StoredRole | null;
  moderatedAt: Date | null;
  moderationReason: string | null;
  moderationNote: string | null;
}

const isContentItemReason = (
  value: string | null,
): value is ContentItemReportReason =>
  value !== null &&
  (CONTENT_ITEM_REPORT_REASONS as readonly string[]).includes(value);

export class ModerationDecisionMapper {
  /** The decision hiding the content, or null when it is visible. */
  static toDomain(row: ModerationColumns): ModerationDecisionVO | null {
    if (row.status !== 'hidden') return null;
    if (!row.moderatedByRole || !row.moderatedAt) {
      // The database CHECK forbids it: a hidden content always carries its decision.
      throw new Error('Hidden content without its moderation decision');
    }
    return ModerationDecisionVO.reconstitute({
      // Set null only if the deciding account row were deleted (accounts are anonymized instead).
      decidedBy: row.moderatedById ?? '',
      decidedByRole: row.moderatedByRole,
      decidedAt: row.moderatedAt,
      reason: isContentItemReason(row.moderationReason)
        ? row.moderationReason
        : 'other',
      note: row.moderationNote,
    });
  }

  /** The columns to write when hiding. */
  static hiddenBy(decision: ModerationDecisionVO) {
    return {
      status: 'hidden' as const,
      moderatedById: decision.decidedBy,
      moderatedByRole: decision.decidedByRole,
      moderatedAt: decision.decidedAt,
      moderationReason: decision.reason,
      moderationNote: decision.note,
    };
  }

  /** The columns to write when restoring: back to visible, no decision kept (the log keeps it). */
  static visible() {
    return {
      status: 'visible' as const,
      moderatedById: null,
      moderatedByRole: null,
      moderatedAt: null,
      moderationReason: null,
      moderationNote: null,
    };
  }
}
