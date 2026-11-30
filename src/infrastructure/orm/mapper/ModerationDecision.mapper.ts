import {
  CONTENT_ITEM_REPORT_REASONS,
  PARKING_REPORT_REASONS,
} from '../../../domain/constants/content-report.constants';
import type { ModerationReason } from '../../../domain/types/content-report.types';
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

const MODERATION_REASONS: readonly string[] = [
  ...CONTENT_ITEM_REPORT_REASONS,
  ...PARKING_REPORT_REASONS,
];

const isModerationReason = (value: string | null): value is ModerationReason =>
  value !== null && MODERATION_REASONS.includes(value);

export class ModerationDecisionMapper {
  /** The decision the content carries (hidden, or "à vérifier"), or null when it is visible. */
  static toDomain(row: ModerationColumns): ModerationDecisionVO | null {
    if (row.status === 'visible') return null;
    if (!row.moderatedByRole || !row.moderatedAt) {
      // The database CHECK forbids it: a decided content always carries its decision.
      throw new Error('Moderated content without its moderation decision');
    }
    return ModerationDecisionVO.reconstitute({
      // Set null only if the deciding account row were deleted (accounts are anonymized instead).
      decidedBy: row.moderatedById ?? '',
      decidedByRole: row.moderatedByRole,
      decidedAt: row.moderatedAt,
      reason: isModerationReason(row.moderationReason)
        ? row.moderationReason
        : 'other',
      note: row.moderationNote,
    });
  }

  /** The columns to write when deciding: `hidden` (comment, photo) or `to_verify` (parking). */
  static decidedBy(
    decision: ModerationDecisionVO,
    status: 'hidden' | 'to_verify' = 'hidden',
  ) {
    return {
      status,
      moderatedById: decision.decidedBy,
      moderatedByRole: decision.decidedByRole,
      moderatedAt: decision.decidedAt,
      moderationReason: decision.reason,
      moderationNote: decision.note,
    };
  }

  /** The columns to write when undoing: back to visible, no decision kept (the log keeps it). */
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
