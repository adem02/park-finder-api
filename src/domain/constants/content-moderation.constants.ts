/**
 * Moderation state of a content (enum ContentStatus). Comments and photos are `visible` or
 * `hidden`; a parking is `visible` or `to_verify` (PR 7b), `hidden` in phase 2.
 */
export const CONTENT_STATUSES = ['visible', 'to_verify', 'hidden'] as const;

/** The free note that comes with a moderation reason (required for "other"). */
export const MODERATION_NOTE_MAX_LENGTH = 500;
