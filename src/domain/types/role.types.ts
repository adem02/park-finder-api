import {
  PERMISSIONS,
  ROLE_RANK,
  STORED_ROLES,
} from '../constants/role.constants';

export type Permission = (typeof PERMISSIONS)[number];
export type StoredRole = (typeof STORED_ROLES)[number];
export type RoleName = keyof typeof ROLE_RANK;
