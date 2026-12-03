import type { CapabilityGrant, Permission } from '../types/role.types';
import { RoleVO } from './Role.vo';

/**
 * Who acts, and with which power: the base of their role, plus the capabilities in force when they
 * are an admin (D1: a capability only adds; D5: admins only). The capabilities given here are the
 * ones read for this request, already in force (ResolveActor filters on the end date).
 */
export class ActorVO {
  private readonly effective: readonly Permission[];

  private constructor(
    readonly userId: string,
    readonly role: RoleVO,
    readonly capabilities: readonly CapabilityGrant[],
  ) {
    const added =
      role.name === 'admin'
        ? capabilities.map((grant) => grant.capability)
        : [];
    this.effective = [...new Set([...role.permissions(), ...added])];
  }

  static create(
    userId: string,
    role: RoleVO,
    capabilities: readonly CapabilityGrant[] = [],
  ): ActorVO {
    return new ActorVO(userId, role, role.name === 'admin' ? capabilities : []);
  }

  permissions(): readonly Permission[] {
    return this.effective;
  }

  can(permission: Permission): boolean {
    return this.effective.includes(permission);
  }
}
