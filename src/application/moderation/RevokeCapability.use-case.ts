import { Inject, Injectable } from '@nestjs/common';
import {
  CAPABILITY_REPOSITORY,
  MODERATION_LOG,
  TRANSACTION_RUNNER,
  USER_REPOSITORY,
  USER_ROLE_REPOSITORY,
} from '../../common/constants/injection-tokens.constants';
import type {
  CapabilityRepository,
  ModerationLog,
  TransactionRunner,
  UserRepository,
  UserRoleRepository,
} from '../gateway';
import { ModerationEntry } from '../../domain/entities/ModerationEntry';
import { ResourceNotFoundException } from '../../domain/exceptions/ResourceNotFound.exception';
import { ModerationPolicy } from '../../domain/policies/ModerationPolicy';
import type { Capability } from '../../domain/types/role.types';
import { ActorVO } from '../../domain/value-objects/Actor.vo';
import { UuidGenerator } from '../../common/utils/UuidGenerator';

export interface RevokeCapabilityRequest {
  actor: ActorVO;
  targetUserId: string;
  capability: Capability;
  reason?: string;
}

/**
 * The super-admin takes a capability back from an admin, with its log entry in the same
 * transaction. Not held, or not an admin any more: nothing changes, nothing is logged.
 */
@Injectable()
export class RevokeCapabilityUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(USER_ROLE_REPOSITORY) private readonly roles: UserRoleRepository,
    @Inject(CAPABILITY_REPOSITORY)
    private readonly capabilities: CapabilityRepository,
    @Inject(MODERATION_LOG) private readonly log: ModerationLog,
    @Inject(TRANSACTION_RUNNER) private readonly transaction: TransactionRunner,
  ) {}

  async execute({
    actor,
    targetUserId,
    capability,
    reason,
  }: RevokeCapabilityRequest): Promise<void> {
    const target = await this.users.findById(targetUserId);
    if (!target) {
      throw new ResourceNotFoundException(`User ${targetUserId} not found`);
    }

    const role = await this.roles.findRoleOf(targetUserId);
    ModerationPolicy.assertCanManageCapabilities(actor, {
      userId: targetUserId,
      role,
    });
    // Not an admin: no capability to take back (lost with the role).
    if (role.name !== 'admin') return;

    await this.transaction.run(async () => {
      const revoked = await this.capabilities.revoke(targetUserId, capability);
      if (!revoked) return;

      await this.log.append(
        ModerationEntry.capabilityRevoked({
          id: UuidGenerator.Generate(),
          actor,
          targetUserId,
          capability,
          reason,
          at: new Date(),
        }),
      );
    });
  }
}
