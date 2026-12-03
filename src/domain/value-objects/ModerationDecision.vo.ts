import {
  CONTENT_ITEM_REPORT_REASONS,
  PARKING_REPORT_REASONS,
} from '../constants/content-report.constants';
import { MODERATION_NOTE_MAX_LENGTH } from '../constants/content-moderation.constants';
import { InvalidModerationDecisionException } from '../exceptions/InvalidModerationDecision.exception';
import type { ModerationReason } from '../types/content-report.types';
import type { ModeratableKind } from '../types/content-moderation.types';
import type { DecisionAuthor } from '../types/moderation.types';
import type { StoredRole } from '../types/role.types';
import { ActorVO } from './Actor.vo';
import { RoleVO } from './Role.vo';

/** The reasons allowed for each kind of content: the same lists as the reports. */
const REASONS_BY_KIND: Record<ModeratableKind, readonly ModerationReason[]> = {
  comment: CONTENT_ITEM_REPORT_REASONS,
  photo: CONTENT_ITEM_REPORT_REASONS,
  parking: PARKING_REPORT_REASONS,
};

/**
 * A decision kept on the content it applies to (a hidden comment or photo, a parking "à vérifier"):
 * who decided, their rank **at that moment** (rule 10: a snapshot, like the price on an order
 * line), when, and why. The reason is shown; the rank decides who may undo it.
 */
export class ModerationDecisionVO {
  private constructor(
    readonly decidedBy: string,
    readonly decidedByRole: StoredRole,
    readonly decidedAt: Date,
    readonly reason: ModerationReason,
    readonly note: string | null,
  ) {}

  /**
   * A decision on a content of this kind: a reason from its report list (comments and photos:
   * inappropriate, personal data…; parkings: paying, private access…), a note for "other".
   */
  static forKind(
    kind: ModeratableKind,
    input: {
      actor: ActorVO;
      reason: string;
      note?: string;
      at: Date;
    },
  ): ModerationDecisionVO {
    const allowed = REASONS_BY_KIND[kind];
    const role = input.actor.role.name;
    if (role === 'user') {
      throw new InvalidModerationDecisionException(
        'Only the team takes moderation decisions.',
      );
    }
    const reason = allowed.find((candidate) => candidate === input.reason);
    if (!reason) {
      throw new InvalidModerationDecisionException(
        `Reason must be one of: ${allowed.join(', ')}.`,
      );
    }
    const note = input.note?.trim() ?? '';
    if (note.length > MODERATION_NOTE_MAX_LENGTH) {
      throw new InvalidModerationDecisionException(
        `A note must be at most ${MODERATION_NOTE_MAX_LENGTH} characters long.`,
      );
    }
    if (reason === 'other' && note.length === 0) {
      throw new InvalidModerationDecisionException(
        'A note is required with the reason "other".',
      );
    }

    return new ModerationDecisionVO(
      input.actor.userId,
      role,
      input.at,
      reason,
      note.length > 0 ? note : null,
    );
  }

  /** Hiding a comment or a photo. */
  static forContentItem(input: {
    actor: ActorVO;
    reason: string;
    note?: string;
    at: Date;
  }): ModerationDecisionVO {
    return ModerationDecisionVO.forKind('comment', input);
  }

  static reconstitute(input: {
    decidedBy: string;
    decidedByRole: StoredRole;
    decidedAt: Date;
    reason: ModerationReason;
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
