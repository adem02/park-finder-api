import { RoleVO } from '../../domain/value-objects/Role.vo';
import type { StoredRole } from '../../domain/types/role.types';

export interface UserRoleRepository {
  findRoleOf(userId: string): Promise<RoleVO>;
  /** Gives the role if the user has none. False when they already had one (nothing changed). */
  grant(userId: string, role: StoredRole, grantedBy: string): Promise<boolean>;
  /** Removes the role if the user has exactly this one. False otherwise (nothing changed). */
  revoke(userId: string, role: StoredRole): Promise<boolean>;
}
