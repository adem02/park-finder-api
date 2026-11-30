import type { ContentReportTarget } from '../../domain/types/content-report.types';
import type { ModeratableTarget } from '../../domain/types/content-moderation.types';
import type { ModerationDecisionVO } from '../../domain/value-objects/ModerationDecision.vo';

/** A comment or a photo as moderation sees it: where it is, who wrote it, the decision hiding it. */
export interface ModeratedContent {
  target: Extract<ContentReportTarget, { kind: 'comment' | 'photo' }>;
  authorId: string;
  /** Null while visible. */
  decision: ModerationDecisionVO | null;
}

export type RestoreOutcome = 'restored' | 'not_hidden' | 'no_room';

/**
 * Hiding and restoring, the same way for every moderatable content (comments, photos): the use
 * cases do not know which one they handle. Each write is conditional on the current state, so of
 * two concurrent requests only one changes anything.
 */
export interface ModeratedContentRepository {
  find(target: ModeratableTarget): Promise<ModeratedContent | null>;

  /** Hides it if visible (a photo also leaves the parking's display list). False if already hidden. */
  hide(
    target: ModeratableTarget,
    decision: ModerationDecisionVO,
  ): Promise<boolean>;

  /**
   * Shows it again if hidden. A photo goes back to the parking's display list, unless the parking
   * already shows `maxVisiblePhotos` (`no_room`, nothing changes).
   */
  restore(
    target: ModeratableTarget,
    maxVisiblePhotos: number,
  ): Promise<RestoreOutcome>;
}
