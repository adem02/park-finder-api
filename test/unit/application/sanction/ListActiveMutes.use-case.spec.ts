import { ListActiveMutesUseCase } from '../../../../src/application/sanction/ListActiveMutes.use-case';
import type { ModerationOverviewRepository } from '../../../../src/application/gateway';
import type { StoredRole } from '../../../../src/domain/types/role.types';
import { ActorVO } from '../../../../src/domain/value-objects/Actor.vo';
import { RoleVO } from '../../../../src/domain/value-objects/Role.vo';
import { muteBy } from './support';

const muteOf = (
  personRole: StoredRole | null,
  issuer: [string, StoredRole],
) => ({
  sanction: muteBy(issuer[0], issuer[1]),
  person: {
    id: `p-${personRole ?? 'user'}`,
    username: 'x',
    role: RoleVO.create(personRole),
  },
  issuerUsername: 'issuer',
});

const setup = (mutes: ReturnType<typeof muteOf>[]) => {
  const overview: jest.Mocked<ModerationOverviewRepository> = {
    findForParking: jest.fn(),
    findActiveMutes: jest.fn().mockResolvedValue(mutes),
  };
  return new ListActiveMutesUseCase(overview);
};

describe('ListActiveMutesUseCase', () => {
  it('should list only the people within the actor’s rank', async () => {
    const useCase = setup([
      muteOf(null, ['m1', 'moderator']),
      muteOf('moderator', ['a1', 'admin']),
    ]);

    const forModerator = await useCase.execute({
      actor: ActorVO.create('m1', RoleVO.create('moderator')),
    });
    const forAdmin = await useCase.execute({
      actor: ActorVO.create('a2', RoleVO.create('admin')),
    });

    expect(forModerator.map((mute) => mute.person.role.name)).toEqual(['user']);
    expect(forAdmin.map((mute) => mute.person.role.name)).toEqual([
      'user',
      'moderator',
    ]);
  });

  it('should say whether the actor may lift each one (rule 10)', async () => {
    const useCase = setup([
      muteOf(null, ['m1', 'moderator']),
      muteOf(null, ['m2', 'moderator']),
    ]);

    const list = await useCase.execute({
      actor: ActorVO.create('m1', RoleVO.create('moderator')),
    });

    expect(list.map((mute) => mute.canLift)).toEqual([true, false]);
  });
});
