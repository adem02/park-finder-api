import { RemoveModeratorUseCase } from '../../../../src/application/moderation/RemoveModerator.use-case';
import { CannotModerateSelfException } from '../../../../src/domain/exceptions/CannotModerateSelf.exception';
import { HasAnotherTeamRoleException } from '../../../../src/domain/exceptions/HasAnotherTeamRole.exception';
import { InsufficientRankException } from '../../../../src/domain/exceptions/InsufficientRank.exception';
import { ResourceNotFoundException } from '../../../../src/domain/exceptions/ResourceNotFound.exception';
import { actorWith, makeDependencies, makeUser } from './support';

const setup = (options: Parameters<typeof makeDependencies>[0] = {}) => {
  const deps = makeDependencies({ targetRole: 'moderator', ...options });
  const useCase = new RemoveModeratorUseCase(
    deps.users,
    deps.roles,
    deps.log,
    deps.transaction,
  );
  return { ...deps, useCase };
};

const superAdmin = actorWith('super_admin');

describe('RemoveModeratorUseCase', () => {
  it('should revoke the moderator role and log it, inside one transaction', async () => {
    const { useCase, roles, log, transaction } = setup();

    await useCase.execute({
      actor: superAdmin,
      targetUserId: 'target-1',
      reason: 'Inactive for months',
    });

    expect(transaction.run).toHaveBeenCalledTimes(1);
    expect(roles.revoke).toHaveBeenCalledWith('target-1', 'moderator');
    const [entry] = log.append.mock.calls[0];
    expect(entry.action).toBe('moderator.removed');
    expect(entry.reason).toBe('Inactive for months');
  });

  it('should change nothing and log nothing for someone who is not a moderator', async () => {
    const { useCase, roles, log } = setup({ targetRole: null });

    await useCase.execute({ actor: superAdmin, targetUserId: 'target-1' });

    expect(roles.revoke).not.toHaveBeenCalled();
    expect(log.append).not.toHaveBeenCalled();
  });

  it('should log nothing when a concurrent request removed the role first', async () => {
    const { useCase, log } = setup({ writeSucceeds: false });

    await useCase.execute({ actor: superAdmin, targetUserId: 'target-1' });

    expect(log.append).not.toHaveBeenCalled();
  });

  it('should refuse to remove an admin through the moderators route', async () => {
    const { useCase } = setup({ targetRole: 'admin' });

    await expect(
      useCase.execute({ actor: superAdmin, targetUserId: 'target-1' }),
    ).rejects.toThrow(HasAnotherTeamRoleException);
  });

  it('should refuse a moderator removing another moderator', async () => {
    const { useCase, roles } = setup();

    await expect(
      useCase.execute({
        actor: actorWith('moderator'),
        targetUserId: 'target-1',
      }),
    ).rejects.toThrow(InsufficientRankException);
    expect(roles.revoke).not.toHaveBeenCalled();
  });

  it('should refuse removing oneself', async () => {
    const { useCase } = setup({ target: makeUser('actor-1') });

    await expect(
      useCase.execute({ actor: superAdmin, targetUserId: 'actor-1' }),
    ).rejects.toThrow(CannotModerateSelfException);
  });

  it('should answer not found for an unknown user', async () => {
    const { useCase } = setup({ target: null });

    await expect(
      useCase.execute({ actor: superAdmin, targetUserId: 'nobody' }),
    ).rejects.toThrow(ResourceNotFoundException);
  });
});
