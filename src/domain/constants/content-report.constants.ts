/** Why someone reports a parking (« Signaler un problème avec ce parking »). */
export const PARKING_REPORT_REASONS = [
  'paying',
  'private_access',
  'not_exists',
  'wrong_info',
  'dangerous',
  'other',
] as const;

/** Why someone reports a comment or a photo. */
export const CONTENT_ITEM_REPORT_REASONS = [
  'inappropriate',
  'personal_data',
  'spam',
  'other',
] as const;

/** Filed by the PlaceGratos account when a vote takes a parking to a net score of -5 or less. */
export const SYSTEM_REPORT_REASON = 'downvoted';

export const REPORT_DETAILS_MAX_LENGTH = 300;

export const CONTENT_REPORT_STATUSES = [
  'pending',
  'dismissed',
  'actioned',
] as const;

/** The moderation queue: contents per page. */
export const REPORT_QUEUE_DEFAULT_LIMIT = 20;
export const REPORT_QUEUE_MAX_LIMIT = 50;

/** One decision covers at most this many reports (the ones the moderator saw on one content). */
export const DISMISS_MAX_REPORTS = 50;
