import type {
  TeamReader,
  UserSearchItem,
} from '../../../../src/application/gateway';
import { SearchUsersUseCase } from '../../../../src/application/moderation/SearchUsers.use-case';
import { USER_SEARCH_LIMIT } from '../../../../src/domain/constants/team.constants';
import { actorWith } from './support';

const person = (
  userId: string,
  role: UserSearchItem['role'],
  isMuted = false,
): UserSearchItem => ({ userId, username: userId, role, isMuted });

describe('SearchUsersUseCase', () => {
  it('should search the trimmed prefix, and say which roles each person may get', async () => {
    const team: jest.Mocked<TeamReader> = {
      listMembers: jest.fn(),
      searchUsers: jest
        .fn()
        .mockResolvedValue([
          person('karim', 'user'),
          person('kevin', 'moderator'),
          person('kahina', 'admin'),
          person('kader', 'user', true),
          person('patron', 'super_admin'),
        ]),
    };
    const useCase = new SearchUsersUseCase(team);

    const result = await useCase.execute({
      actor: actorWith('super_admin', 'patron'),
      query: '  ka ',
    });

    expect(team.searchUsers).toHaveBeenCalledWith('ka', USER_SEARCH_LIMIT);
    expect(result.map((item) => [item.userId, item.canAppointAs])).toEqual([
      ['karim', ['moderator', 'admin']],
      ['kevin', ['admin']],
      ['kahina', []],
      ['kader', []],
      ['patron', []],
    ]);
  });
});
