import { CONTENT_ITEM_REPORT_REASONS } from '../constants/content-report.constants';
import { MODERATION_NOTE_MAX_LENGTH } from '../constants/content-moderation.constants';
import { InvalidModerationDecisionException } from '../exceptions/InvalidModerationDecision.exception';
import type { ContentItemReportReason } from '../types/content-report.types';
import type { DecisionAuthor } from '../types/moderation.types';
import type { StoredRole } from '../types/role.types';
import { ActorVO } from './Actor.vo';
import { RoleVO } from './Role.vo';

const isContentItemReason = (value: string): value is ContentItemReportReason =>
  (CONTENT_ITEM_REPORT_REASONS as readonly string[]).includes(value);

/**
 * A decision kept on the content it hides: who decided, their rank **at that moment** (rule 10:
 * a snapshot, like the price on an order line), when, and why. The author of the content reads
 * the reason; the rank decides who may undo it.
 */
export class ModerationDecisionVO {
  private constructor(
    readonly decidedBy: string,
    readonly decidedByRole: StoredRole,
    readonly decidedAt: Date,
    readonly reason: ContentItemReportReason,
    readonly note: string | null,
  ) {}

  /** Hiding a comment or a photo: a reason from the same list as the reports, a note for "other". */
  static forContentItem(input: {
    actor: ActorVO;
    reason: string;
    note?: string;
    at: Date;
  }): ModerationDecisionVO {
    const role = input.actor.role.name;
    if (role === 'user') {
      throw new InvalidModerationDecisionException(
        'Only the team takes moderation decisions.',
      );
    }
    if (!isContentItemReason(input.reason)) {
      throw new InvalidModerationDecisionException(
        `Reason must be one of: ${CONTENT_ITEM_REPORT_REASONS.join(', ')}.`,
      );
    }
    const note = input.note?.trim() ?? '';
    if (note.length > MODERATION_NOTE_MAX_LENGTH) {
      throw new InvalidModerationDecisionException(
        `A note must be at most ${MODERATION_NOTE_MAX_LENGTH} characters long.`,
      );
    }
    if (input.reason === 'other' && note.length === 0) {
      throw new InvalidModerationDecisionException(
        'A note is required with the reason "other".',
      );
    }

    return new ModerationDecisionVO(
      input.actor.userId,
      role,
      input.at,
      input.reason,
      note.length > 0 ? note : null,
    );
  }

  static reconstitute(input: {
    decidedBy: string;
    decidedByRole: StoredRole;
    decidedAt: Date;
    reason: ContentItemReportReason;
    note: string | null;
  }): ModerationDecisionVO {
    return new ModerationDecisionVO(
      input.decidedBy,
      input.decidedByRole,
      input.decidedAt,
      input.reason,
      input.note,
    );
  }

  /** Who may undo it is decided against this (ModerationPolicy.canUndo). */
  author(): DecisionAuthor {
    return { userId: this.decidedBy, role: RoleVO.create(this.decidedByRole) };
  }
}
