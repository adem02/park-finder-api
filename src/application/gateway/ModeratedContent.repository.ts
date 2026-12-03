import type { ContentReportTarget } from '../../domain/types/content-report.types';
import type { ModeratableTarget } from '../../domain/types/content-moderation.types';
import type { ModerationDecisionVO } from '../../domain/value-objects/ModerationDecision.vo';

/** A content as moderation sees it: where it is, who posted it, the decision it carries. */
export interface ModeratedContent {
  target: ContentReportTarget;
  authorId: string;
  /** Null while the content carries no decision (visible). */
  decision: ModerationDecisionVO | null;
}

export type UndoOutcome = 'undone' | 'not_moderated' | 'no_room';

/**
 * Applying and undoing a moderation decision, the same way for every moderatable content: a
 * comment or a photo is hidden, a parking is marked "à vérifier". The use cases do not know which
 * one they handle (pattern Strategy). Each write is conditional on the current state, so of two
 * concurrent requests only one changes anything.
 */
export interface ModeratedContentRepository {
  find(target: ModeratableTarget): Promise<ModeratedContent | null>;

  /**
   * Applies the decision if the content carries none: a comment or photo becomes hidden (a photo
   * also leaves the parking's display list), a parking becomes "à vérifier". False if it already
   * carried one.
   */
  applyDecision(
    target: ModeratableTarget,
    decision: ModerationDecisionVO,
  ): Promise<boolean>;

  /**
   * Removes the decision if there is one. A photo goes back to the parking's display list, unless
   * the parking already shows `maxVisiblePhotos` (`no_room`, nothing changes).
   */
  undoDecision(
    target: ModeratableTarget,
    maxVisiblePhotos: number,
  ): Promise<UndoOutcome>;

  /**
   * The person's own contents that carry a decision (hidden comments and photos, parkings "à
   * vérifier"), the most recent decision first: the "Modération" panel of their profile.
   */
  findDecidedContentsOf(authorId: string): Promise<ModeratedContent[]>;
}
