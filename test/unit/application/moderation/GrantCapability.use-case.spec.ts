import { GrantCapabilityUseCase } from '../../../../src/application/moderation/GrantCapability.use-case';
import { CapabilityForAdminsOnlyException } from '../../../../src/domain/exceptions/CapabilityForAdminsOnly.exception';
import { InsufficientRankException } from '../../../../src/domain/exceptions/InsufficientRank.exception';
import { InvalidCapabilityExpiryException } from '../../../../src/domain/exceptions/InvalidCapabilityExpiry.exception';
import { ResourceNotFoundException } from '../../../../src/domain/exceptions/ResourceNotFound.exception';
import { actorWith, makeDependencies } from './support';

const setup = (options: Parameters<typeof makeDependencies>[0] = {}) => {
  const deps = makeDependencies({ targetRole: 'admin', ...options });
  const useCase = new GrantCapabilityUseCase(
    deps.users,
    deps.roles,
    deps.capabilities,
    deps.log,
    deps.transaction,
  );
  return { ...deps, useCase };
};

const superAdmin = actorWith('super_admin');
const inAMonth = () => new Date(Date.now() + 30 * 24 * 3_600_000);

describe('GrantCapabilityUseCase', () => {
  it('should grant the capability and log it with its end date, inside one transaction', async () => {
    const { useCase, capabilities, log, transaction } = setup();
    const expiresAt = inAMonth();

    await useCase.execute({
      actor: superAdmin,
      targetUserId: 'target-1',
      capability: 'moderators.manage',
      expiresAt,
      reason: 'Renfort pour l’été',
    });

    expect(transaction.run).toHaveBeenCalledTimes(1);
    expect(capabilities.grant).toHaveBeenCalledWith(
      'target-1',
      { capability: 'moderators.manage', expiresAt },
      'actor-1',
    );
    expect(log.append.mock.calls[0][0]).toMatchObject({
      action: 'capability.granted',
      targetId: 'target-1',
      reason: 'Renfort pour l’été',
      metadata: {
        capability: 'moderators.manage',
        expiresAt: expiresAt.toISOString(),
      },
    });
  });

  it('should log "none" for a capability with no end', async () => {
    const { useCase, log } = setup();

    await useCase.execute({
      actor: superAdmin,
      targetUserId: 'target-1',
      capability: 'sanctions.long',
      expiresAt: null,
    });

    expect(log.append.mock.calls[0][0].metadata).toEqual({
      capability: 'sanctions.long',
      expiresAt: 'none',
    });
  });

  it('should log nothing when the same capability with the same end is already there', async () => {
    const { useCase, log } = setup({ capabilityGrant: 'unchanged' });

    await useCase.execute({
      actor: superAdmin,
      targetUserId: 'target-1',
      capability: 'sanctions.long',
      expiresAt: null,
    });

    expect(log.append).not.toHaveBeenCalled();
  });

  it('should refuse when the role was removed in between (the write checks it)', async () => {
    const { useCase, log } = setup({ capabilityGrant: 'not_admin' });

    await expect(
      useCase.execute({
        actor: superAdmin,
        targetUserId: 'target-1',
        capability: 'sanctions.long',
        expiresAt: null,
      }),
    ).rejects.toThrow(CapabilityForAdminsOnlyException);
    expect(log.append).not.toHaveBeenCalled();
  });

  it.each([null, 'moderator'])(
    'should refuse a %s (admins only, D5)',
    async (role) => {
      const { useCase, capabilities } = setup({ targetRole: role });

      await expect(
        useCase.execute({
          actor: superAdmin,
          targetUserId: 'target-1',
          capability: 'moderators.manage',
          expiresAt: null,
        }),
      ).rejects.toThrow(CapabilityForAdminsOnlyException);
      expect(capabilities.grant).not.toHaveBeenCalled();
    },
  );

  it('should refuse an end date in the past', async () => {
    const { useCase, capabilities } = setup();

    await expect(
      useCase.execute({
        actor: superAdmin,
        targetUserId: 'target-1',
        capability: 'moderators.manage',
        expiresAt: new Date(Date.now() - 1000),
      }),
    ).rejects.toThrow(InvalidCapabilityExpiryException);
    expect(capabilities.grant).not.toHaveBeenCalled();
  });

  it('should refuse an admin granting a capability, even holding it (no re-delegation)', async () => {
    const { useCase, capabilities } = setup();

    await expect(
      useCase.execute({
        actor: actorWith('admin'),
        targetUserId: 'target-1',
        capability: 'moderators.manage',
        expiresAt: null,
      }),
    ).rejects.toThrow(InsufficientRankException);
    expect(capabilities.grant).not.toHaveBeenCalled();
  });

  it('should answer not found for an unknown user', async () => {
    const { useCase } = setup({ target: null });

    await expect(
      useCase.execute({
        actor: superAdmin,
        targetUserId: 'nobody',
        capability: 'moderators.manage',
        expiresAt: null,
      }),
    ).rejects.toThrow(ResourceNotFoundException);
  });
});
