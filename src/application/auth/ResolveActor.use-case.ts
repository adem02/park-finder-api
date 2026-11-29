import { Inject, Injectable } from '@nestjs/common';
import { USER_ROLE_REPOSITORY } from '../../common/constants/injection-tokens.constants';
import type { UserRoleRepository } from '../gateway';
import { ActorVO } from '../../domain/value-objects/Actor.vo';

export interface ResolveActorRequest {
  userId: string;
}

@Injectable()
export class ResolveActorUseCase {
  constructor(
    @Inject(USER_ROLE_REPOSITORY)
    private readonly userRoleRepository: UserRoleRepository,
  ) {}

  async execute({ userId }: ResolveActorRequest): Promise<ActorVO> {
    const role = await this.userRoleRepository.findRoleOf(userId);

    return ActorVO.create(userId, role);
  }
}
