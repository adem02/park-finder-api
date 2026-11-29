import { Permission } from '../types/role.types';
import { RoleVO } from './Role.vo';

export class ActorVO {
  private constructor(
    readonly userId: string,
    readonly role: RoleVO,
  ) {}

  static create(userId: string, role: RoleVO): ActorVO {
    return new ActorVO(userId, role);
  }

  permissions(): readonly Permission[] {
    return this.role.permissions();
  }

  can(permission: Permission): boolean {
    return this.role.has(permission);
  }
}
