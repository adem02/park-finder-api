import { Inject, Injectable } from '@nestjs/common';
import {
  MODERATION_LOG,
  SANCTION_REPOSITORY,
  TRANSACTION_RUNNER,
  USER_REPOSITORY,
  USER_ROLE_REPOSITORY,
} from '../../common/constants/injection-tokens.constants';
import type {
  ModerationLog,
  SanctionRepository,
  TransactionRunner,
  UserRepository,
  UserRoleRepository,
} from '../gateway';
import { ModerationEntry } from '../../domain/entities/ModerationEntry';
import { ResourceNotFoundException } from '../../domain/exceptions/ResourceNotFound.exception';
import { ModerationPolicy } from '../../domain/policies/ModerationPolicy';
import type { AppointableRole } from '../../domain/types/team.types';
import { ActorVO } from '../../domain/value-objects/Actor.vo';
import { UuidGenerator } from '../../common/utils/UuidGenerator';

export interface AppointTeamMemberRequest {
  actor: ActorVO;
  targetUserId: string;
  role: AppointableRole;
  reason?: string;
}

/**
 * Appoints a moderator or an admin, and writes it to the audit log in the same transaction.
 * The person's row is locked while checking and writing (the lock sanctions use too), so a mute
 * issued at the same moment cannot slip in between the check and the appointment (D7).
 * Already in that role, or a concurrent change got there first: nothing changes, nothing is logged.
 */
@Injectable()
export class AppointTeamMemberUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(USER_ROLE_REPOSITORY) private readonly roles: UserRoleRepository,
    @Inject(SANCTION_REPOSITORY) private readonly sanctions: SanctionRepository,
    @Inject(MODERATION_LOG) private readonly log: ModerationLog,
    @Inject(TRANSACTION_RUNNER) private readonly transaction: TransactionRunner,
  ) {}

  async execute({
    actor,
    targetUserId,
    role,
    reason,
  }: AppointTeamMemberRequest): Promise<void> {
    const target = await this.users.findById(targetUserId);
    if (!target || target.isDeleted() || target.isSystem()) {
      throw new ResourceNotFoundException(`User ${targetUserId} not found`);
    }

    await this.transaction.run(async () => {
      await this.sanctions.lockPerson(targetUserId);
      const at = new Date();
      const previousRole = await this.roles.findRoleOf(targetUserId);
      if (previousRole.name === role) {
        // Already there: still refuse an actor who may not act on them (no hint either way).
        ModerationPolicy.assertCanActOn(actor, {
          userId: targetUserId,
          role: previousRole,
        });
        return;
      }

      const isMuted = (await this.sanctions.findNotLifted(targetUserId)).some(
        (sanction) => sanction.isActiveMute(at),
      );
      ModerationPolicy.assertCanAppoint(
        actor,
        { userId: targetUserId, role: previousRole, isMuted },
        role,
      );

      const written =
        previousRole.name === 'user'
          ? await this.roles.grant(targetUserId, role, actor.userId)
          : await this.roles.replace(
              targetUserId,
              previousRole.name,
              role,
              actor.userId,
            );
      if (!written) return;

      await this.log.append(
        ModerationEntry.appointed({
          id: UuidGenerator.Generate(),
          actor,
          targetUserId,
          role,
          previousRole: previousRole.name,
          reason,
          at,
        }),
      );
    });
  }
}
