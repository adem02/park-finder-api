import { AppointTeamMemberUseCase } from '../../../../src/application/moderation/AppointTeamMember.use-case';
import { CannotAppointMutedPersonException } from '../../../../src/domain/exceptions/CannotAppointMutedPerson.exception';
import { CannotModerateSelfException } from '../../../../src/domain/exceptions/CannotModerateSelf.exception';
import { HasAnotherTeamRoleException } from '../../../../src/domain/exceptions/HasAnotherTeamRole.exception';
import { InsufficientRankException } from '../../../../src/domain/exceptions/InsufficientRank.exception';
import { ResourceNotFoundException } from '../../../../src/domain/exceptions/ResourceNotFound.exception';
import { actorWith, makeDependencies, makeUser, muteOnTarget } from './support';

const setup = (options: Parameters<typeof makeDependencies>[0] = {}) => {
  const deps = makeDependencies(options);
  const useCase = new AppointTeamMemberUseCase(
    deps.users,
    deps.roles,
    deps.sanctions,
    deps.log,
    deps.transaction,
  );
  return { ...deps, useCase };
};

const superAdmin = actorWith('super_admin');

describe('AppointTeamMemberUseCase', () => {
  describe('a moderator', () => {
    it('should grant the role and log it, inside one transaction, the person locked', async () => {
      const { useCase, roles, sanctions, log, transaction } = setup();

      await useCase.execute({
        actor: superAdmin,
        targetUserId: 'target-1',
        role: 'moderator',
        reason: 'Knows Reims well',
      });

      expect(transaction.run).toHaveBeenCalledTimes(1);
      expect(sanctions.lockPerson).toHaveBeenCalledWith('target-1');
      expect(roles.grant).toHaveBeenCalledWith(
        'target-1',
        'moderator',
        'actor-1',
      );
      const [entry] = log.append.mock.calls[0];
      expect(entry).toMatchObject({
        action: 'moderator.appointed',
        actor: 'actor-1',
        actorRole: 'super_admin',
        targetId: 'target-1',
        reason: 'Knows Reims well',
        metadata: null,
      });
    });

    it('should change nothing and log nothing for someone already a moderator', async () => {
      const { useCase, roles, log } = setup({ targetRole: 'moderator' });

      await useCase.execute({
        actor: superAdmin,
        targetUserId: 'target-1',
        role: 'moderator',
      });

      expect(roles.grant).not.toHaveBeenCalled();
      expect(log.append).not.toHaveBeenCalled();
    });

    it('should refuse to turn an admin into a moderator', async () => {
      const { useCase, roles } = setup({ targetRole: 'admin' });

      await expect(
        useCase.execute({
          actor: superAdmin,
          targetUserId: 'target-1',
          role: 'moderator',
        }),
      ).rejects.toThrow(HasAnotherTeamRoleException);
      expect(roles.grant).not.toHaveBeenCalled();
    });
  });

  describe('an admin', () => {
    it('should grant the role to a plain user, with no previous role in the log', async () => {
      const { useCase, roles, log } = setup();

      await useCase.execute({
        actor: superAdmin,
        targetUserId: 'target-1',
        role: 'admin',
      });

      expect(roles.grant).toHaveBeenCalledWith('target-1', 'admin', 'actor-1');
      expect(log.append.mock.calls[0][0]).toMatchObject({
        action: 'admin.appointed',
        metadata: null,
      });
    });

    it('should promote a moderator in one write, and log the role they had', async () => {
      const { useCase, roles, log } = setup({ targetRole: 'moderator' });

      await useCase.execute({
        actor: superAdmin,
        targetUserId: 'target-1',
        role: 'admin',
      });

      expect(roles.grant).not.toHaveBeenCalled();
      expect(roles.replace).toHaveBeenCalledWith(
        'target-1',
        'moderator',
        'admin',
        'actor-1',
      );
      expect(log.append.mock.calls[0][0]).toMatchObject({
        action: 'admin.appointed',
        metadata: { previousRole: 'moderator' },
      });
    });

    it('should log nothing when the role changed in between (conditional write)', async () => {
      const { useCase, log } = setup({
        targetRole: 'moderator',
        writeSucceeds: false,
      });

      await useCase.execute({
        actor: superAdmin,
        targetUserId: 'target-1',
        role: 'admin',
      });

      expect(log.append).not.toHaveBeenCalled();
    });

    it('should refuse an admin appointing an admin (no admins.manage)', async () => {
      const { useCase, roles } = setup();

      await expect(
        useCase.execute({
          actor: actorWith('admin'),
          targetUserId: 'target-1',
          role: 'admin',
        }),
      ).rejects.toThrow(InsufficientRankException);
      expect(roles.grant).not.toHaveBeenCalled();
    });

    it('should refuse to touch a super-admin', async () => {
      const { useCase, roles } = setup({ targetRole: 'super_admin' });

      await expect(
        useCase.execute({
          actor: superAdmin,
          targetUserId: 'target-1',
          role: 'admin',
        }),
      ).rejects.toThrow(InsufficientRankException);
      expect(roles.replace).not.toHaveBeenCalled();
    });
  });

  it.each(['moderator', 'admin'] as const)(
    'should refuse a person whose voice is cut right now, as %s (D7)',
    async (role) => {
      const { useCase, roles, log } = setup({
        targetSanctions: [muteOnTarget()],
      });

      await expect(
        useCase.execute({ actor: superAdmin, targetUserId: 'target-1', role }),
      ).rejects.toThrow(CannotAppointMutedPersonException);
      expect(roles.grant).not.toHaveBeenCalled();
      expect(log.append).not.toHaveBeenCalled();
    },
  );

  it('should accept a person whose mute has ended', async () => {
    const ended = muteOnTarget('24h');
    jest.useFakeTimers({ now: Date.now() + 2 * 24 * 3_600_000 });
    try {
      const { useCase, roles } = setup({ targetSanctions: [ended] });

      await useCase.execute({
        actor: superAdmin,
        targetUserId: 'target-1',
        role: 'moderator',
      });

      expect(roles.grant).toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('should refuse appointing oneself', async () => {
    const { useCase, roles } = setup({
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
    expect(roles.grant).not.toHaveBeenCalled();
  });

  it.each([
    ['an unknown user', null],
    ['a deleted account', makeUser('target-1', 'compte-supprime-0123456789ab')],
    ['the system account', makeUser('system-placegratos', 'PlaceGratos')],
  ])('should answer not found for %s', async (_label, target) => {
    const { useCase, roles } = setup({ target });

    await expect(
      useCase.execute({
        actor: superAdmin,
        targetUserId: 'target-1',
        role: 'moderator',
      }),
    ).rejects.toThrow(ResourceNotFoundException);
    expect(roles.grant).not.toHaveBeenCalled();
  });

  it('should let a failed log write fail the whole action', async () => {
    const { useCase, log } = setup();
    log.append.mockRejectedValue(new Error('database down'));

    await expect(
      useCase.execute({
        actor: superAdmin,
        targetUserId: 'target-1',
        role: 'moderator',
      }),
    ).rejects.toThrow('database down');
  });
});
