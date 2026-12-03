import { Inject, Injectable } from '@nestjs/common';
import {
  CAPABILITY_REPOSITORY,
  USER_ROLE_REPOSITORY,
} from '../../common/constants/injection-tokens.constants';
import type { CapabilityRepository, UserRoleRepository } from '../gateway';
import { ActorVO } from '../../domain/value-objects/Actor.vo';

export interface ResolveActorRequest {
  userId: string;
}

/**
 * The actor of a request, read from the database each time (never from the JWT, E1): the role,
 * and for an admin the capabilities in force now. Only admins pay the second query.
 */
@Injectable()
export class ResolveActorUseCase {
  constructor(
    @Inject(USER_ROLE_REPOSITORY)
    private readonly userRoleRepository: UserRoleRepository,
    @Inject(CAPABILITY_REPOSITORY)
    private readonly capabilityRepository: CapabilityRepository,
  ) {}

  async execute({ userId }: ResolveActorRequest): Promise<ActorVO> {
    const role = await this.userRoleRepository.findRoleOf(userId);
    const capabilities =
      role.name === 'admin'
        ? await this.capabilityRepository.findInForce(userId, new Date())
        : [];

    return ActorVO.create(userId, role, capabilities);
  }
}
