import { ResolveActorUseCase } from '../../../../src/application/auth/ResolveActor.use-case';
import type { UserRoleRepository } from '../../../../src/application/gateway/UserRole.repository';
import { RoleVO } from '../../../../src/domain/value-objects/Role.vo';

const makeRepository = (role: RoleVO): jest.Mocked<UserRoleRepository> => ({
  findRoleOf: jest.fn().mockResolvedValue(role),
  grant: jest.fn(),
  grantReplacing: jest.fn(),
  replace: jest.fn(),
  countWithRole: jest.fn(),
  revoke: jest.fn(),
});

describe('ResolveActorUseCase', () => {
  it('should build the actor from the role stored for this user', async () => {
    const repository = makeRepository(RoleVO.create('moderator'));
    const useCase = new ResolveActorUseCase(repository);

    const actor = await useCase.execute({ userId: 'user-1' });

    expect(repository.findRoleOf).toHaveBeenCalledWith('user-1');
    expect(actor.userId).toBe('user-1');
    expect(actor.role.name).toBe('moderator');
  });

  it('should give a plain user no team permission', async () => {
    const useCase = new ResolveActorUseCase(
      makeRepository(RoleVO.create(null)),
    );

    const actor = await useCase.execute({ userId: 'user-1' });

    expect(actor.permissions()).toEqual([]);
  });

  it('should read the role again on every call (a removed role takes effect at once)', async () => {
    const repository = makeRepository(RoleVO.create('moderator'));
    const useCase = new ResolveActorUseCase(repository);

    await useCase.execute({ userId: 'user-1' });
    repository.findRoleOf.mockResolvedValue(RoleVO.create(null));
    const actor = await useCase.execute({ userId: 'user-1' });

    expect(repository.findRoleOf).toHaveBeenCalledTimes(2);
    expect(actor.can('comment.hide')).toBe(false);
  });
});
