import type { AppointableRole } from '../types/team.types';
import type { Permission, RoleName } from '../types/role.types';

/**
 * Who may appoint or remove each role (decisions.md, PR 11). `admins.manage` belongs to the
 * super-admin only and is never granted as a capability; `moderators.manage` may be (PR 12).
 */
export const APPOINTMENT_PERMISSION = {
  moderator: 'moderators.manage',
  admin: 'admins.manage',
} as const satisfies Record<AppointableRole, Permission>;

/**
 * The role a person must have to be appointed: a moderator is promoted to admin in one go (role
 * replaced in the same transaction), an admin is never turned into a moderator here.
 */
export const APPOINTABLE_FROM = {
  moderator: ['user'],
  admin: ['user', 'moderator'],
} as const satisfies Record<AppointableRole, readonly RoleName[]>;

/** Finding a person to appoint: by the start of their username, case-insensitive. */
export const USER_SEARCH_MIN_LENGTH = 2;
export const USER_SEARCH_LIMIT = 10;
