import { Inject, Injectable } from '@nestjs/common';
import {
  SANCTION_REPOSITORY,
  USER_REPOSITORY,
  USER_ROLE_REPOSITORY,
} from '../../common/constants/injection-tokens.constants';
import type {
  SanctionHistoryItem,
  SanctionRepository,
  UserRepository,
  UserRoleRepository,
} from '../gateway';
import { ResourceNotFoundException } from '../../domain/exceptions/ResourceNotFound.exception';
import { ModerationPolicy } from '../../domain/policies/ModerationPolicy';
import { ActorVO } from '../../domain/value-objects/Actor.vo';

/**
 * A person's sanctions, past and current, for the team before deciding (a repeat offence should
 * not go unnoticed). Within rank: never a peer's, a higher rank's, or one's own.
 */
@Injectable()
export class ListUserSanctionsUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(USER_ROLE_REPOSITORY) private readonly roles: UserRoleRepository,
    @Inject(SANCTION_REPOSITORY) private readonly sanctions: SanctionRepository,
  ) {}

  async execute({
    actor,
    targetUserId,
  }: {
    actor: ActorVO;
    targetUserId: string;
  }): Promise<SanctionHistoryItem[]> {
    const target = await this.users.findById(targetUserId);
    if (!target)
      throw new ResourceNotFoundException(`User ${targetUserId} not found`);

    ModerationPolicy.assertCanActOn(actor, {
      userId: targetUserId,
      role: await this.roles.findRoleOf(targetUserId),
    });
    return this.sanctions.findHistory(targetUserId);
  }
}
