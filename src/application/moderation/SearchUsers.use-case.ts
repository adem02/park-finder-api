import { Inject, Injectable } from '@nestjs/common';
import { TEAM_READER } from '../../common/constants/injection-tokens.constants';
import type { TeamReader, UserSearchItem } from '../gateway';
import { USER_SEARCH_LIMIT } from '../../domain/constants/team.constants';
import { ModerationPolicy } from '../../domain/policies/ModerationPolicy';
import type { AppointableRole } from '../../domain/types/team.types';
import { ActorVO } from '../../domain/value-objects/Actor.vo';
import { RoleVO } from '../../domain/value-objects/Role.vo';

export interface UserSearchView extends UserSearchItem {
  /** The roles the actor may appoint this person to right now ("may I?" answered by the API). */
  canAppointAs: AppointableRole[];
}

const APPOINTABLE_ROLES: readonly AppointableRole[] = ['moderator', 'admin'];

/**
 * Finding a person to appoint, by the start of their username (decisions.md, PR 11). Each result
 * says which roles the actor may give them, so the screen never offers a refused appointment.
 */
@Injectable()
export class SearchUsersUseCase {
  constructor(@Inject(TEAM_READER) private readonly team: TeamReader) {}

  async execute({
    actor,
    query,
  }: {
    actor: ActorVO;
    query: string;
  }): Promise<UserSearchView[]> {
    const found = await this.team.searchUsers(query.trim(), USER_SEARCH_LIMIT);

    return found.map((person) => ({
      ...person,
      canAppointAs: APPOINTABLE_ROLES.filter((role) =>
        ModerationPolicy.canAppoint(
          actor,
          {
            userId: person.userId,
            role: RoleVO.create(person.role === 'user' ? null : person.role),
            isMuted: person.isMuted,
          },
          role,
        ),
      ),
    }));
  }
}
