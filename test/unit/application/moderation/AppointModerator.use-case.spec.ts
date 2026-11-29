import { AppointModeratorUseCase } from '../../../../src/application/moderation/AppointModerator.use-case';
import { CannotModerateSelfException } from '../../../../src/domain/exceptions/CannotModerateSelf.exception';
import { HasAnotherTeamRoleException } from '../../../../src/domain/exceptions/HasAnotherTeamRole.exception';
import { InsufficientRankException } from '../../../../src/domain/exceptions/InsufficientRank.exception';
import { ResourceNotFoundException } from '../../../../src/domain/exceptions/ResourceNotFound.exception';
import { actorWith, makeDependencies, makeUser } from './support';

const setup = (options: Parameters<typeof makeDependencies>[0] = {}) => {
  const deps = makeDependencies(options);
  const useCase = new AppointModeratorUseCase(
    deps.users,
    deps.roles,
    deps.log,
    deps.transaction,
  );
  return { ...deps, useCase };
};

const superAdmin = actorWith('super_admin');

describe('AppointModeratorUseCase', () => {
  it('should grant the moderator role and log it, inside one transaction', async () => {
    const { useCase, roles, log, transaction } = setup();

    await useCase.execute({
      actor: superAdmin,
      targetUserId: 'target-1',
      reason: 'Knows Reims well',
    });

    expect(transaction.run).toHaveBeenCalledTimes(1);
    expect(roles.grant).toHaveBeenCalledWith(
      'target-1',
      'moderator',
      'actor-1',
    );
    expect(log.append).toHaveBeenCalledTimes(1);
    const [entry] = log.append.mock.calls[0];
    expect(entry.action).toBe('moderator.appointed');
    expect(entry.actor).toBe('actor-1');
    expect(entry.actorRole).toBe('super_admin');
    expect(entry.targetId).toBe('target-1');
    expect(entry.reason).toBe('Knows Reims well');
  });

  it('should change nothing and log nothing for someone already a moderator', async () => {
    const { useCase, roles, log } = setup({ targetRole: 'moderator' });

    await useCase.execute({ actor: superAdmin, targetUserId: 'target-1' });

    expect(roles.grant).not.toHaveBeenCalled();
    expect(log.append).not.toHaveBeenCalled();
  });

  it('should log nothing when a concurrent request granted the role first', async () => {
    const { useCase, log } = setup({ writeSucceeds: false });

    await useCase.execute({ actor: superAdmin, targetUserId: 'target-1' });

    expect(log.append).not.toHaveBeenCalled();
  });

  it('should refuse to turn an admin into a moderator', async () => {
    const { useCase, roles } = setup({ targetRole: 'admin' });

    await expect(
      useCase.execute({ actor: superAdmin, targetUserId: 'target-1' }),
    ).rejects.toThrow(HasAnotherTeamRoleException);
    expect(roles.grant).not.toHaveBeenCalled();
  });

  it('should refuse an actor acting on an equal rank', async () => {
    const { useCase } = setup({ targetRole: 'admin' });

    await expect(
      useCase.execute({ actor: actorWith('admin'), targetUserId: 'target-1' }),
    ).rejects.toThrow(InsufficientRankException);
  });

  it('should refuse appointing oneself', async () => {
    const { useCase, roles } = setup({ target: makeUser('actor-1') });

    await expect(
      useCase.execute({ actor: superAdmin, targetUserId: 'actor-1' }),
    ).rejects.toThrow(CannotModerateSelfException);
    expect(roles.grant).not.toHaveBeenCalled();
  });

  it.each([
    ['an unknown user', null],
    ['a deleted account', makeUser('target-1', 'compte-supprime-0123456789ab')],
    ['the system account', makeUser('system-placegratos', 'PlaceGratos')],
  ])('should answer not found for %s', async (_label, target) => {
    const { useCase, roles } = setup({ target });

    await expect(
      useCase.execute({ actor: superAdmin, targetUserId: 'target-1' }),
    ).rejects.toThrow(ResourceNotFoundException);
    expect(roles.grant).not.toHaveBeenCalled();
  });

  it('should let a failed log write fail the whole action', async () => {
    const { useCase, log } = setup();
    log.append.mockRejectedValue(new Error('database down'));

    await expect(
      useCase.execute({ actor: superAdmin, targetUserId: 'target-1' }),
    ).rejects.toThrow('database down');
  });
});
