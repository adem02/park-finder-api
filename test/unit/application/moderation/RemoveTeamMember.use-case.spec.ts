import { RemoveTeamMemberUseCase } from '../../../../src/application/moderation/RemoveTeamMember.use-case';
import { CannotModerateSelfException } from '../../../../src/domain/exceptions/CannotModerateSelf.exception';
import { HasAnotherTeamRoleException } from '../../../../src/domain/exceptions/HasAnotherTeamRole.exception';
import { InsufficientRankException } from '../../../../src/domain/exceptions/InsufficientRank.exception';
import { ResourceNotFoundException } from '../../../../src/domain/exceptions/ResourceNotFound.exception';
import { actorWith, makeDependencies, makeUser } from './support';

const setup = (options: Parameters<typeof makeDependencies>[0] = {}) => {
  const deps = makeDependencies(options);
  const useCase = new RemoveTeamMemberUseCase(
    deps.users,
    deps.roles,
    deps.log,
    deps.transaction,
  );
  return { ...deps, useCase };
};

const superAdmin = actorWith('super_admin');

describe('RemoveTeamMemberUseCase', () => {
  it.each(['moderator', 'admin'] as const)(
    'should take a %s back to a plain user and log it, inside one transaction',
    async (role) => {
      const { useCase, roles, log, transaction } = setup({ targetRole: role });

      await useCase.execute({
        actor: superAdmin,
        targetUserId: 'target-1',
        role,
        reason: 'Plus disponible',
      });

      expect(transaction.run).toHaveBeenCalledTimes(1);
      expect(roles.revoke).toHaveBeenCalledWith('target-1', role);
      expect(log.append.mock.calls[0][0]).toMatchObject({
        action: `${role}.removed`,
        targetId: 'target-1',
        reason: 'Plus disponible',
      });
    },
  );

  it('should change nothing and log nothing for a plain user', async () => {
    const { useCase, roles, log } = setup();

    await useCase.execute({
      actor: superAdmin,
      targetUserId: 'target-1',
      role: 'admin',
    });

    expect(roles.revoke).not.toHaveBeenCalled();
    expect(log.append).not.toHaveBeenCalled();
  });

  it('should log nothing when a concurrent request removed the role first', async () => {
    const { useCase, log } = setup({
      targetRole: 'admin',
      writeSucceeds: false,
    });

    await useCase.execute({
      actor: superAdmin,
      targetUserId: 'target-1',
      role: 'admin',
    });

    expect(log.append).not.toHaveBeenCalled();
  });

  it('should refuse removing the admin role from a moderator (another team role)', async () => {
    const { useCase, roles } = setup({ targetRole: 'moderator' });

    await expect(
      useCase.execute({
        actor: superAdmin,
        targetUserId: 'target-1',
        role: 'admin',
      }),
    ).rejects.toThrow(HasAnotherTeamRoleException);
    expect(roles.revoke).not.toHaveBeenCalled();
  });

  it('should refuse a super-admin removing another super-admin (workflow only)', async () => {
    const { useCase } = setup({ targetRole: 'super_admin' });

    await expect(
      useCase.execute({
        actor: superAdmin,
        targetUserId: 'target-1',
        role: 'admin',
      }),
    ).rejects.toThrow(InsufficientRankException);
  });

  it('should refuse an admin removing a moderator (no moderators.manage yet)', async () => {
    const { useCase, roles } = setup({ targetRole: 'moderator' });

    await expect(
      useCase.execute({
        actor: actorWith('admin'),
        targetUserId: 'target-1',
        role: 'moderator',
      }),
    ).rejects.toThrow(InsufficientRankException);
    expect(roles.revoke).not.toHaveBeenCalled();
  });

  it('should refuse removing oneself', async () => {
    const { useCase } = setup({
      target: makeUser('actor-1'),
      targetRole: 'super_admin',
    });

    await expect(
      useCase.execute({
        actor: superAdmin,
        targetUserId: 'actor-1',
        role: 'admin',
      }),
    ).rejects.toThrow(CannotModerateSelfException);
  });

  it('should answer not found for an unknown user', async () => {
    const { useCase } = setup({ target: null });

    await expect(
      useCase.execute({
        actor: superAdmin,
        targetUserId: 'nobody',
        role: 'moderator',
      }),
    ).rejects.toThrow(ResourceNotFoundException);
  });
});
