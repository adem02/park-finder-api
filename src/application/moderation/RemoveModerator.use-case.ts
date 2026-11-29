import { Inject, Injectable } from '@nestjs/common';
import {
  MODERATION_LOG,
  TRANSACTION_RUNNER,
  USER_REPOSITORY,
  USER_ROLE_REPOSITORY,
} from '../../common/constants/injection-tokens.constants';
import type {
  ModerationLog,
  TransactionRunner,
  UserRepository,
  UserRoleRepository,
} from '../gateway';
import { ModerationEntry } from '../../domain/entities/ModerationEntry';
import { HasAnotherTeamRoleException } from '../../domain/exceptions/HasAnotherTeamRole.exception';
import { ResourceNotFoundException } from '../../domain/exceptions/ResourceNotFound.exception';
import { ModerationPolicy } from '../../domain/policies/ModerationPolicy';
import { ActorVO } from '../../domain/value-objects/Actor.vo';
import { UuidGenerator } from '../../common/utils/UuidGenerator';

export interface RemoveModeratorRequest {
  actor: ActorVO;
  targetUserId: string;
  reason?: string;
}

/**
 * Takes the moderator role back, and writes it to the audit log in the same transaction.
 * Their past decisions stay (rule 9). Not a moderator, or a concurrent request got there first:
 * nothing changes, nothing is logged.
 */
@Injectable()
export class RemoveModeratorUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(USER_ROLE_REPOSITORY) private readonly roles: UserRoleRepository,
    @Inject(MODERATION_LOG) private readonly log: ModerationLog,
    @Inject(TRANSACTION_RUNNER) private readonly transaction: TransactionRunner,
  ) {}

  async execute({
    actor,
    targetUserId,
    reason,
  }: RemoveModeratorRequest): Promise<void> {
    const target = await this.users.findById(targetUserId);
    if (!target) {
      throw new ResourceNotFoundException(`User ${targetUserId} not found`);
    }

    const targetRole = await this.roles.findRoleOf(targetUserId);
    ModerationPolicy.assertCanActOn(actor, {
      userId: targetUserId,
      role: targetRole,
    });
    if (!targetRole.isTeamMember()) return;
    if (targetRole.name !== 'moderator')
      throw new HasAnotherTeamRoleException();

    await this.transaction.run(async () => {
      const revoked = await this.roles.revoke(targetUserId, 'moderator');
      if (!revoked) return;

      await this.log.append(
        ModerationEntry.moderatorRemoved({
          id: UuidGenerator.Generate(),
          actor,
          targetUserId,
          reason,
          at: new Date(),
        }),
      );
    });
  }
}
