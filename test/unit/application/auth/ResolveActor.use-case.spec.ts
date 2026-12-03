import { ResolveActorUseCase } from '../../../../src/application/auth/ResolveActor.use-case';
import type { CapabilityRepository } from '../../../../src/application/gateway/Capability.repository';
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

const makeCapabilities = (
  grants: Awaited<ReturnType<CapabilityRepository['findInForce']>> = [],
): jest.Mocked<CapabilityRepository> => ({
  findInForce: jest.fn().mockResolvedValue(grants),
  findInForceFor: jest.fn(),
  grant: jest.fn(),
  revoke: jest.fn(),
});

describe('ResolveActorUseCase', () => {
  it('should build the actor from the role stored for this user', async () => {
    const repository = makeRepository(RoleVO.create('moderator'));
    const useCase = new ResolveActorUseCase(repository, makeCapabilities());

    const actor = await useCase.execute({ userId: 'user-1' });

    expect(repository.findRoleOf).toHaveBeenCalledWith('user-1');
    expect(actor.userId).toBe('user-1');
    expect(actor.role.name).toBe('moderator');
  });

  it('should give a plain user no team permission', async () => {
    const useCase = new ResolveActorUseCase(
      makeRepository(RoleVO.create(null)),
      makeCapabilities(),
    );

    const actor = await useCase.execute({ userId: 'user-1' });

    expect(actor.permissions()).toEqual([]);
  });

  it('should read the role again on every call (a removed role takes effect at once)', async () => {
    const repository = makeRepository(RoleVO.create('moderator'));
    const useCase = new ResolveActorUseCase(repository, makeCapabilities());

    await useCase.execute({ userId: 'user-1' });
    repository.findRoleOf.mockResolvedValue(RoleVO.create(null));
    const actor = await useCase.execute({ userId: 'user-1' });

    expect(repository.findRoleOf).toHaveBeenCalledTimes(2);
    expect(actor.can('comment.hide')).toBe(false);
  });
  it('should add the capabilities in force to an admin', async () => {
    const capabilities = makeCapabilities([
      { capability: 'moderators.manage', expiresAt: null },
    ]);
    const useCase = new ResolveActorUseCase(
      makeRepository(RoleVO.create('admin')),
      capabilities,
    );

    const actor = await useCase.execute({ userId: 'user-1' });

    expect(capabilities.findInForce).toHaveBeenCalledWith(
      'user-1',
      expect.any(Date),
    );
    expect(actor.can('moderators.manage')).toBe(true);
  });

  it.each([null, 'moderator', 'super_admin'])(
    'should not read capabilities for a %s (admins only, D5)',
    async (role) => {
      const capabilities = makeCapabilities();
      const useCase = new ResolveActorUseCase(
        makeRepository(RoleVO.create(role)),
        capabilities,
      );

      await useCase.execute({ userId: 'user-1' });

      expect(capabilities.findInForce).not.toHaveBeenCalled();
    },
  );
});
