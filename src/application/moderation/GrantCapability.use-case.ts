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
import { CapabilityForAdminsOnlyException } from '../../domain/exceptions/CapabilityForAdminsOnly.exception';
import { ResourceNotFoundException } from '../../domain/exceptions/ResourceNotFound.exception';
import { ModerationPolicy } from '../../domain/policies/ModerationPolicy';
import type { Capability } from '../../domain/types/role.types';
import { ActorVO } from '../../domain/value-objects/Actor.vo';
import { UuidGenerator } from '../../common/utils/UuidGenerator';

export interface GrantCapabilityRequest {
  actor: ActorVO;
  targetUserId: string;
  capability: Capability;
  /** Null: no end (D4). */
  expiresAt: Date | null;
  reason?: string;
}

/**
 * The super-admin grants an admin a capability, or changes its end date (decisions.md, PR 12),
 * with its log entry in the same transaction. The same capability with the same end date changes
 * nothing and logs nothing. The write itself checks the person is still an admin.
 */
@Injectable()
export class GrantCapabilityUseCase {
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
    expiresAt,
    reason,
  }: GrantCapabilityRequest): Promise<void> {
    const target = await this.users.findById(targetUserId);
    if (!target || target.isDeleted() || target.isSystem()) {
      throw new ResourceNotFoundException(`User ${targetUserId} not found`);
    }

    const at = new Date();
    const member = {
      userId: targetUserId,
      role: await this.roles.findRoleOf(targetUserId),
    };
    ModerationPolicy.assertCanManageCapabilities(actor, member);
    ModerationPolicy.assertCanReceiveCapability(member, expiresAt, at);

    const grant = { capability, expiresAt };
    await this.transaction.run(async () => {
      const outcome = await this.capabilities.grant(
        targetUserId,
        grant,
        actor.userId,
      );
      if (outcome === 'not_admin') throw new CapabilityForAdminsOnlyException();
      if (outcome === 'unchanged') return;

      await this.log.append(
        ModerationEntry.capabilityGranted({
          id: UuidGenerator.Generate(),
          actor,
          targetUserId,
          grant,
          reason,
          at,
        }),
      );
    });
  }
}
