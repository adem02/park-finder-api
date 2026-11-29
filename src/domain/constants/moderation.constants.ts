export const MODERATION_ACTIONS = [
  'moderator.appointed',
  'moderator.removed',
  'super_admin.granted',
  'super_admin.revoked',
] as const;

/** The GitHub workflow is not an app role: it is logged as this actor role. */
export const WORKFLOW_ACTOR_ROLE = 'workflow';

export const MODERATION_TARGET_TYPES = ['user'] as const;

export const MODERATION_REASON_MAX_LENGTH = 500;
