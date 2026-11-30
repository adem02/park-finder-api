import { CONTENT_STATUSES } from '../constants/content-moderation.constants';

export type ContentStatus = (typeof CONTENT_STATUSES)[number];

/** What the team can hide and restore in phase 1. */
export type ModeratableTarget =
  | { readonly kind: 'comment'; readonly commentId: string }
  | { readonly kind: 'photo'; readonly photoId: string };

export type ModeratableKind = ModeratableTarget['kind'];

/**
 * Who reads: hidden content shows only to its author (with the reason) and to the team
 * (docs/moderation-domain.md, section 3). Every read of comments and photos takes one.
 */
export interface ContentViewer {
  readonly userId: string | null;
  readonly seesHidden: boolean;
}
