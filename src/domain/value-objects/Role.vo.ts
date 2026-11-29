import {
  ROLE_PERMISSIONS,
  ROLE_RANK,
  STORED_ROLES,
} from '../constants/role.constants';
import { GUARDIAN_BADGE } from '../constants/badge.constants';
import { RoleBadge } from '../types/badge.types';
import { InvalidRoleException } from '../exceptions/InvalidRole.exception';
import { Permission, RoleName, StoredRole } from '../types/role.types';

export class RoleVO {
  private constructor(readonly name: RoleName) {}

  static create(stored: string | null): RoleVO {
    if (stored === null) return new RoleVO('user');
    if (!RoleVO.isStoredRole(stored)) throw new InvalidRoleException();

    return new RoleVO(stored);
  }

  permissions(): readonly Permission[] {
    return ROLE_PERMISSIONS[this.name];
  }

  has(permission: Permission): boolean {
    return this.permissions().includes(permission);
  }

  isTeamMember(): boolean {
    return this.name !== 'user';
  }

  /** The badge a role shows on the profile: derived from the role, so it goes away with it. */
  badge(): RoleBadge | null {
    return this.isTeamMember() ? GUARDIAN_BADGE : null;
  }

  outranks(other: RoleVO): boolean {
    return ROLE_RANK[this.name] > ROLE_RANK[other.name];
  }

  private static isStoredRole(value: string): value is StoredRole {
    return (STORED_ROLES as readonly string[]).includes(value);
  }
}
