import { RoleVO } from '../../domain/value-objects/Role.vo';
import type { StoredRole } from '../../domain/types/role.types';

export interface UserRoleRepository {
  findRoleOf(userId: string): Promise<RoleVO>;
  /** Gives the role if the user has none. False when they already had one (nothing changed). */
  grant(userId: string, role: StoredRole, grantedBy: string): Promise<boolean>;
  /**
   * Gives the role, replacing any other one (super-admin workflow only). False when the user
   * already had exactly this role (nothing changed).
   */
  grantReplacing(
    userId: string,
    role: StoredRole,
    grantedBy: string,
  ): Promise<boolean>;
  /**
   * Replaces the role only if the user still has `from` (a moderator promoted to admin):
   * conditional write. False when their role changed in between (nothing changed).
   */
  replace(
    userId: string,
    from: StoredRole,
    to: StoredRole,
    grantedBy: string,
  ): Promise<boolean>;
  countWithRole(role: StoredRole): Promise<number>;
  /** Removes the role if the user has exactly this one. False otherwise (nothing changed). */
  revoke(userId: string, role: StoredRole): Promise<boolean>;
}
