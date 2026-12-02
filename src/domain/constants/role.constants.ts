export const ROLE_RANK = {
  user: 0,
  moderator: 1,
  admin: 2,
  super_admin: 3,
} as const;

export const STORED_ROLES = [
  'moderator',
  'admin',
  'super_admin',
] as const satisfies readonly (keyof typeof ROLE_RANK)[];

export const PERMISSIONS = [
  'reports.review',
  'comment.hide',
  'comment.restore',
  'photo.hide',
  'photo.restore',
  'parking.flag',
  'user.warn',
  'user.mute',
  'sanction.lift',
  'moderation_log.read',
  'moderators.manage',
  'admins.manage',
  'sanctions.long',
] as const;

type PermissionList = readonly (typeof PERMISSIONS)[number][];

const MODERATOR_PERMISSIONS: PermissionList = [
  'reports.review',
  'comment.hide',
  'comment.restore',
  'photo.hide',
  'photo.restore',
  'parking.flag',
  'user.warn',
  'user.mute',
  'sanction.lift',
  'moderation_log.read',
];

const ADMIN_PERMISSIONS: PermissionList = [...MODERATOR_PERMISSIONS];

const SUPER_ADMIN_PERMISSIONS: PermissionList = PERMISSIONS;

export const ROLE_PERMISSIONS: Readonly<
  Record<keyof typeof ROLE_RANK, PermissionList>
> = {
  user: [],
  moderator: MODERATOR_PERMISSIONS,
  admin: ADMIN_PERMISSIONS,
  super_admin: SUPER_ADMIN_PERMISSIONS,
};

/**
 * What the super-admin may grant an admin on top of the admin base (D2, decisions.md PR 12): a
 * closed list, each one a permission. `users.view_personal_data` and
 * `parkings.act_without_approval` come with the features they unlock.
 */
export const CAPABILITIES = [
  'moderators.manage',
  'sanctions.long',
] as const satisfies readonly (typeof PERMISSIONS)[number][];
