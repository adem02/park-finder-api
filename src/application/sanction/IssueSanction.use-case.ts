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
import { Sanction } from '../../domain/entities/Sanction';
import { AlreadyMutedException } from '../../domain/exceptions/AlreadyMuted.exception';
import { ResourceNotFoundException } from '../../domain/exceptions/ResourceNotFound.exception';
import { ModerationPolicy } from '../../domain/policies/ModerationPolicy';
import type { MuteDuration } from '../../domain/types/sanction.types';
import { ActorVO } from '../../domain/value-objects/Actor.vo';
import { UuidGenerator } from '../../common/utils/UuidGenerator';

export type IssueSanctionRequest = {
  actor: ActorVO;
  targetUserId: string;
  reason: string;
} & ({ type: 'warning' } | { type: 'mute'; duration: MuteDuration });

/**
 * Warns or mutes a person. Rank against the person (rule 2), and for a mute a duration within the
 * issuer's cap. The system account and deleted accounts are never sanctioned (rule 12). One mute
 * at a time: the person's row is locked while checking and writing, so two moderators muting at
 * once cannot both succeed. The sanction and its log entry succeed or fail together (rule 5).
 */
@Injectable()
export class IssueSanctionUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(USER_ROLE_REPOSITORY) private readonly roles: UserRoleRepository,
    @Inject(SANCTION_REPOSITORY) private readonly sanctions: SanctionRepository,
    @Inject(MODERATION_LOG) private readonly log: ModerationLog,
    @Inject(TRANSACTION_RUNNER) private readonly transaction: TransactionRunner,
  ) {}

  async execute(request: IssueSanctionRequest): Promise<{ id: string }> {
    const { actor, targetUserId, reason } = request;
    const target = await this.users.findById(targetUserId);
    if (!target || target.isDeleted() || target.isSystem()) {
      throw new ResourceNotFoundException(`User ${targetUserId} not found`);
    }

    ModerationPolicy.assertCanActOn(actor, {
      userId: targetUserId,
      role: await this.roles.findRoleOf(targetUserId),
    });
    if (request.type === 'mute') {
      ModerationPolicy.assertCanMuteFor(actor, request.duration);
    }

    const at = new Date();
    const identity = { id: UuidGenerator.Generate(), userId: targetUserId };
    const sanction =
      request.type === 'mute'
        ? Sanction.mute({
            ...identity,
            issuer: actor,
            duration: request.duration,
            reason,
            at,
          })
        : Sanction.warning({ ...identity, issuer: actor, reason, at });

    await this.transaction.run(async () => {
      await this.sanctions.lockPerson(targetUserId);
      if (sanction.type === 'mute') {
        const current = (await this.sanctions.findNotLifted(targetUserId)).find(
          (existing) => existing.isActiveMute(at),
        );
        if (current) throw new AlreadyMutedException(current.endsAt);
      }

      await this.sanctions.insert(sanction);
      await this.log.append(
        ModerationEntry.sanctionIssued({
          id: UuidGenerator.Generate(),
          actor,
          sanction,
        }),
      );
    });

    return { id: sanction.id };
  }
}
