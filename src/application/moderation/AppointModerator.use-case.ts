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

export interface AppointModeratorRequest {
  actor: ActorVO;
  targetUserId: string;
  reason?: string;
}

/**
 * Makes a user a moderator, and writes it to the audit log in the same transaction.
 * Already a moderator, or a concurrent request got there first: nothing changes, nothing is logged.
 */
@Injectable()
export class AppointModeratorUseCase {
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
  }: AppointModeratorRequest): Promise<void> {
    const target = await this.users.findById(targetUserId);
    if (!target || target.isDeleted() || target.isSystem()) {
      throw new ResourceNotFoundException(`User ${targetUserId} not found`);
    }

    const targetRole = await this.roles.findRoleOf(targetUserId);
    ModerationPolicy.assertCanActOn(actor, {
      userId: targetUserId,
      role: targetRole,
    });
    if (targetRole.name === 'moderator') return;
    if (targetRole.isTeamMember()) throw new HasAnotherTeamRoleException();

    await this.transaction.run(async () => {
      const granted = await this.roles.grant(
        targetUserId,
        'moderator',
        actor.userId,
      );
      if (!granted) return;

      await this.log.append(
        ModerationEntry.moderatorAppointed({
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
