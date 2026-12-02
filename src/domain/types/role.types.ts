import {
  CAPABILITIES,
  PERMISSIONS,
  ROLE_RANK,
  STORED_ROLES,
} from '../constants/role.constants';

export type Permission = (typeof PERMISSIONS)[number];
export type StoredRole = (typeof STORED_ROLES)[number];
export type RoleName = keyof typeof ROLE_RANK;
export type Capability = (typeof CAPABILITIES)[number];

/** A capability an admin holds, and until when (null: no end, D4). */
export interface CapabilityGrant {
  capability: Capability;
  expiresAt: Date | null;
}
