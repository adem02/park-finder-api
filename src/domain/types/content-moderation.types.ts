import { CONTENT_STATUSES } from '../constants/content-moderation.constants';

export type ContentStatus = (typeof CONTENT_STATUSES)[number];

/** What the team moderates in phase 1: a comment or a photo is hidden, a parking marked "à vérifier". */
export type ModeratableTarget =
  | { readonly kind: 'comment'; readonly commentId: string }
  | { readonly kind: 'photo'; readonly photoId: string }
  | { readonly kind: 'parking'; readonly parkingId: string };

export type ModeratableKind = ModeratableTarget['kind'];

/** The contents that disappear for the public when moderated (a parking "à vérifier" stays shown). */
export type HideableKind = Exclude<ModeratableKind, 'parking'>;

/**
 * Who reads: hidden content shows only to its author (with the reason) and to the team
 * (docs/moderation-domain.md, section 3). Every read of comments and photos takes one.
 */
export interface ContentViewer {
  readonly userId: string | null;
  readonly seesHidden: boolean;
}
