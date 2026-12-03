import { Inject, Injectable } from '@nestjs/common';
import {
  CAPABILITY_REPOSITORY,
  TEAM_READER,
} from '../../common/constants/injection-tokens.constants';
import type {
  CapabilityRepository,
  TeamMemberItem,
  TeamReader,
} from '../gateway';
import type { CapabilityGrant } from '../../domain/types/role.types';
import { ModerationPolicy } from '../../domain/policies/ModerationPolicy';
import { ActorVO } from '../../domain/value-objects/Actor.vo';
import { RoleVO } from '../../domain/value-objects/Role.vo';

export interface TeamMemberView extends TeamMemberItem {
  /** "May I?" answered by the API: the screen shows « Retirer » only when this is true. */
  canRemove: boolean;
  /** An admin's capabilities in force, shown to whoever manages capabilities; empty otherwise. */
  capabilities: CapabilityGrant[];
}

/**
 * The « Équipe » tab: the members the actor may see (decisions.md, PR 11). The policy decides the
 * scope, the repository applies it in SQL, and each member is checked again before it leaves.
 */
@Injectable()
export class ListTeamUseCase {
  constructor(
    @Inject(TEAM_READER) private readonly team: TeamReader,
    @Inject(CAPABILITY_REPOSITORY)
    private readonly capabilities: CapabilityRepository,
  ) {}

  async execute({ actor }: { actor: ActorVO }): Promise<TeamMemberView[]> {
    const members = await this.team.listMembers(
      ModerationPolicy.teamScope(actor),
    );

    const visible = members.filter((member) =>
      ModerationPolicy.canSeeTeamMember(actor, member.role),
    );
    const capabilities = actor.can('admins.manage')
      ? await this.capabilities.findInForceFor(
          visible
            .filter((member) => member.role === 'admin')
            .map((member) => member.userId),
          new Date(),
        )
      : new Map<string, CapabilityGrant[]>();

    return visible.map((member) => ({
      ...member,
      canRemove: ModerationPolicy.canRemove(actor, {
        userId: member.userId,
        role: RoleVO.create(member.role),
      }),
      capabilities: capabilities.get(member.userId) ?? [],
    }));
  }
}
