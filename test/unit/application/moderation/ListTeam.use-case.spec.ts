import type {
  CapabilityRepository,
  TeamMemberItem,
  TeamReader,
} from '../../../../src/application/gateway';
import { ListTeamUseCase } from '../../../../src/application/moderation/ListTeam.use-case';
import type { StoredRole } from '../../../../src/domain/types/role.types';
import { ActorVO } from '../../../../src/domain/value-objects/Actor.vo';
import { RoleVO } from '../../../../src/domain/value-objects/Role.vo';
import { actorWith } from './support';

const member = (userId: string, role: StoredRole): TeamMemberItem => ({
  userId,
  username: userId,
  role,
  grantedAt: new Date('2026-11-29'),
  grantedBy: { kind: 'user', id: 'actor-1', username: 'chef' },
});

const setup = (members: TeamMemberItem[]) => {
  const team: jest.Mocked<TeamReader> = {
    listMembers: jest.fn().mockResolvedValue(members),
    searchUsers: jest.fn(),
  };
  const capabilities = {
    findInForceFor: jest
      .fn()
      .mockResolvedValue(
        new Map([
          ['chef', [{ capability: 'moderators.manage', expiresAt: null }]],
        ]),
      ),
  } as unknown as jest.Mocked<CapabilityRepository>;
  return {
    team,
    capabilities,
    useCase: new ListTeamUseCase(team, capabilities),
  };
};

describe('ListTeamUseCase', () => {
  it('should ask the repository for the scope the policy decides, and say who may be removed', async () => {
    const { team, capabilities, useCase } = setup([
      member('patron', 'super_admin'),
      member('chef', 'admin'),
      member('modo', 'moderator'),
    ]);

    const result = await useCase.execute({
      actor: actorWith('super_admin', 'patron'),
    });

    expect(team.listMembers).toHaveBeenCalledWith([
      'moderator',
      'admin',
      'super_admin',
    ]);
    expect(result.map((item) => [item.userId, item.canRemove])).toEqual([
      ['patron', false],
      ['chef', true],
      ['modo', true],
    ]);
    // The super-admin sees each admin's capabilities, asked for admins only.
    expect(capabilities.findInForceFor).toHaveBeenCalledWith(
      ['chef'],
      expect.any(Date),
    );
    expect(result.map((item) => item.capabilities.length)).toEqual([0, 1, 0]);
  });

  it('should show an admin with moderators.manage the moderators, without capabilities', async () => {
    const { capabilities, useCase } = setup([member('modo', 'moderator')]);
    const manager = ActorVO.create('chef', RoleVO.create('admin'), [
      { capability: 'moderators.manage', expiresAt: null },
    ]);

    const result = await useCase.execute({ actor: manager });

    expect(
      result.map((item) => [item.userId, item.canRemove, item.capabilities]),
    ).toEqual([['modo', true, []]]);
    expect(capabilities.findInForceFor).not.toHaveBeenCalled();
  });

  it('should drop a member outside the scope, even if the repository returns one', async () => {
    const { useCase } = setup([member('modo', 'moderator')]);

    expect(await useCase.execute({ actor: actorWith('admin') })).toEqual([]);
  });
});
