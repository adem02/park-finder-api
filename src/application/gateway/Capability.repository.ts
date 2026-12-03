import type {
  Capability,
  CapabilityGrant,
} from '../../domain/types/role.types';

export interface CapabilityRepository {
  /** The capabilities in force for this person at `now` (end date null or later). */
  findInForce(userId: string, now: Date): Promise<CapabilityGrant[]>;
  /** The same for several people, by user id (the « Équipe » list). */
  findInForceFor(
    userIds: readonly string[],
    now: Date,
  ): Promise<Map<string, CapabilityGrant[]>>;
  /**
   * Grants the capability, or changes its end date, only while the person is an admin
   * (conditional write: a role removed in between makes it fail). Returns 'unchanged' when the
   * same capability with the same end date is already there, 'not_admin' when they are not an admin.
   */
  grant(
    userId: string,
    grant: CapabilityGrant,
    grantedBy: string,
  ): Promise<'written' | 'unchanged' | 'not_admin'>;
  /** Takes it back. False when they did not have it (nothing changed). */
  revoke(userId: string, capability: Capability): Promise<boolean>;
}
