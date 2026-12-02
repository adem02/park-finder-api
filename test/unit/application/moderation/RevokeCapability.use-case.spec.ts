import { RevokeCapabilityUseCase } from '../../../../src/application/moderation/RevokeCapability.use-case';
import { InsufficientRankException } from '../../../../src/domain/exceptions/InsufficientRank.exception';
import { actorWith, makeDependencies } from './support';

const setup = (options: Parameters<typeof makeDependencies>[0] = {}) => {
  const deps = makeDependencies({ targetRole: 'admin', ...options });
  const useCase = new RevokeCapabilityUseCase(
    deps.users,
    deps.roles,
    deps.capabilities,
    deps.log,
    deps.transaction,
  );
  return { ...deps, useCase };
};

const superAdmin = actorWith('super_admin');

describe('RevokeCapabilityUseCase', () => {
  it('should take the capability back and log it, inside one transaction', async () => {
    const { useCase, capabilities, log, transaction } = setup();

    await useCase.execute({
      actor: superAdmin,
      targetUserId: 'target-1',
      capability: 'sanctions.long',
      reason: 'Plus nécessaire',
    });

    expect(transaction.run).toHaveBeenCalledTimes(1);
    expect(capabilities.revoke).toHaveBeenCalledWith(
      'target-1',
      'sanctions.long',
    );
    expect(log.append.mock.calls[0][0]).toMatchObject({
      action: 'capability.revoked',
      reason: 'Plus nécessaire',
      metadata: { capability: 'sanctions.long' },
    });
  });

  it('should log nothing when the capability was not held', async () => {
    const { useCase, log } = setup({ capabilityRevoked: false });

    await useCase.execute({
      actor: superAdmin,
      targetUserId: 'target-1',
      capability: 'sanctions.long',
    });

    expect(log.append).not.toHaveBeenCalled();
  });

  it('should change nothing for someone who is no longer an admin', async () => {
    const { useCase, capabilities, log } = setup({ targetRole: null });

    await useCase.execute({
      actor: superAdmin,
      targetUserId: 'target-1',
      capability: 'sanctions.long',
    });

    expect(capabilities.revoke).not.toHaveBeenCalled();
    expect(log.append).not.toHaveBeenCalled();
  });

  it('should refuse an admin', async () => {
    const { useCase } = setup();

    await expect(
      useCase.execute({
        actor: actorWith('admin'),
        targetUserId: 'target-1',
        capability: 'sanctions.long',
      }),
    ).rejects.toThrow(InsufficientRankException);
  });
});
