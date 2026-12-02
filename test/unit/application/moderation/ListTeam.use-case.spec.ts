import type {
  TeamMemberItem,
  TeamReader,
} from '../../../../src/application/gateway';
import { ListTeamUseCase } from '../../../../src/application/moderation/ListTeam.use-case';
import type { StoredRole } from '../../../../src/domain/types/role.types';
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
  return { team, useCase: new ListTeamUseCase(team) };
};

describe('ListTeamUseCase', () => {
  it('should ask the repository for the scope the policy decides, and say who may be removed', async () => {
    const { team, useCase } = setup([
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
  });

  it('should drop a member outside the scope, even if the repository returns one', async () => {
    const { useCase } = setup([member('modo', 'moderator')]);

    expect(await useCase.execute({ actor: actorWith('admin') })).toEqual([]);
  });
});
