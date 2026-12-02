import { Inject, Injectable } from '@nestjs/common';
import { TEAM_READER } from '../../common/constants/injection-tokens.constants';
import type { TeamMemberItem, TeamReader } from '../gateway';
import { ModerationPolicy } from '../../domain/policies/ModerationPolicy';
import { ActorVO } from '../../domain/value-objects/Actor.vo';
import { RoleVO } from '../../domain/value-objects/Role.vo';

export interface TeamMemberView extends TeamMemberItem {
  /** "May I?" answered by the API: the screen shows « Retirer » only when this is true. */
  canRemove: boolean;
}

/**
 * The « Équipe » tab: the members the actor may see (decisions.md, PR 11). The policy decides the
 * scope, the repository applies it in SQL, and each member is checked again before it leaves.
 */
@Injectable()
export class ListTeamUseCase {
  constructor(@Inject(TEAM_READER) private readonly team: TeamReader) {}

  async execute({ actor }: { actor: ActorVO }): Promise<TeamMemberView[]> {
    const members = await this.team.listMembers(
      ModerationPolicy.teamScope(actor),
    );

    return members
      .filter((member) => ModerationPolicy.canSeeTeamMember(actor, member.role))
      .map((member) => ({
        ...member,
        canRemove: ModerationPolicy.canRemove(actor, {
          userId: member.userId,
          role: RoleVO.create(member.role),
        }),
      }));
  }
}
