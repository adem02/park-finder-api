export const MODERATION_ACTIONS = [
  'moderator.appointed',
  'moderator.removed',
  'admin.appointed',
  'admin.removed',
  'capability.granted',
  'capability.revoked',
  'super_admin.granted',
  'super_admin.revoked',
  'reports.dismissed',
  'comment.hidden',
  'comment.restored',
  'photo.hidden',
  'photo.restored',
  'parking.flagged',
  'parking.unflagged',
  'user.warned',
  'user.muted',
  'sanction.lifted',
] as const;

/** The GitHub workflow is not an app role: it is logged as this actor role. */
export const WORKFLOW_ACTOR_ROLE = 'workflow';

/** What an entry is about: a person, or a piece of content (the kinds of ContentReportTarget). */
export const MODERATION_TARGET_TYPES = [
  'user',
  'parking',
  'comment',
  'photo',
] as const;

export const MODERATION_REASON_MAX_LENGTH = 500;

export const MODERATION_LOG_DEFAULT_LIMIT = 50;
export const MODERATION_LOG_MAX_LIMIT = 100;
