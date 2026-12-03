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
import type { AppointableRole } from '../../domain/types/team.types';
import { ActorVO } from '../../domain/value-objects/Actor.vo';
import { UuidGenerator } from '../../common/utils/UuidGenerator';

export interface RemoveTeamMemberRequest {
  actor: ActorVO;
  targetUserId: string;
  role: AppointableRole;
  reason?: string;
}

/**
 * Takes a moderator or an admin back to a plain user (decisions.md, PR 11), and writes it to the
 * audit log in the same transaction. Their past decisions stay (rule 9). Not in that role, or a
 * concurrent request got there first: nothing changes, nothing is logged.
 */
@Injectable()
export class RemoveTeamMemberUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(USER_ROLE_REPOSITORY) private readonly roles: UserRoleRepository,
    @Inject(MODERATION_LOG) private readonly log: ModerationLog,
    @Inject(TRANSACTION_RUNNER) private readonly transaction: TransactionRunner,
  ) {}

  async execute({
    actor,
    targetUserId,
    role,
    reason,
  }: RemoveTeamMemberRequest): Promise<void> {
    const target = await this.users.findById(targetUserId);
    if (!target) {
      throw new ResourceNotFoundException(`User ${targetUserId} not found`);
    }

    const targetRole = await this.roles.findRoleOf(targetUserId);
    const member = { userId: targetUserId, role: targetRole };
    ModerationPolicy.assertCanActOn(actor, member);
    if (!targetRole.isTeamMember()) return;
    if (targetRole.name !== role) throw new HasAnotherTeamRoleException();
    ModerationPolicy.assertCanRemove(actor, member);

    await this.transaction.run(async () => {
      const revoked = await this.roles.revoke(targetUserId, role);
      if (!revoked) return;

      await this.log.append(
        ModerationEntry.removed({
          id: UuidGenerator.Generate(),
          actor,
          targetUserId,
          role,
          reason,
          at: new Date(),
        }),
      );
    });
  }
}
