import { LiftSanctionUseCase } from '../../../../src/application/sanction/LiftSanction.use-case';
import type { ModerationLog } from '../../../../src/application/gateway';
import type { TransactionRunner } from '../../../../src/application/gateway/TransactionRunner';
import type { Sanction } from '../../../../src/domain/entities/Sanction';
import type { StoredRole } from '../../../../src/domain/types/role.types';
import { CannotUndoDecisionException } from '../../../../src/domain/exceptions/CannotUndoDecision.exception';
import { ResourceNotFoundException } from '../../../../src/domain/exceptions/ResourceNotFound.exception';
import { ActorVO } from '../../../../src/domain/value-objects/Actor.vo';
import { RoleVO } from '../../../../src/domain/value-objects/Role.vo';
import { muteBy, sanctionRepository } from './support';

const actorAs = (role: StoredRole, id: string) =>
  ActorVO.create(id, RoleVO.create(role));

const setup = (sanction: Sanction | null, lifts = true) => {
  const sanctions = sanctionRepository({
    findById: jest.fn().mockResolvedValue(sanction),
    lift: jest.fn().mockResolvedValue(lifts),
  });
  const log: jest.Mocked<ModerationLog> = { append: jest.fn() };
  const transaction: jest.Mocked<TransactionRunner> = {
    run: jest.fn((work: () => Promise<unknown>) => work()) as never,
  };
  return {
    useCase: new LiftSanctionUseCase(sanctions, log, transaction),
    sanctions,
    log,
  };
};

describe('LiftSanctionUseCase', () => {
  it('should let its issuer lift it, and log the reason', async () => {
    const { useCase, sanctions, log } = setup(muteBy('modo-1', 'moderator'));

    await useCase.execute({
      actor: actorAs('moderator', 'modo-1'),
      sanctionId: 's-1',
      reason: '  recours accepté ',
    });

    expect(sanctions.lift).toHaveBeenCalledWith(
      's-1',
      'modo-1',
      'recours accepté',
      expect.any(Date),
    );
    expect(log.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'sanction.lifted',
        reason: 'recours accepté',
      }),
    );
  });

  it('should let a higher rank than the issuer lift it', async () => {
    const { useCase, sanctions } = setup(muteBy('modo-1', 'moderator'));

    await useCase.execute({
      actor: actorAs('admin', 'admin-1'),
      sanctionId: 's-1',
    });

    expect(sanctions.lift).toHaveBeenCalled();
  });

  it.each<[StoredRole, StoredRole]>([
    ['moderator', 'moderator'],
    ['moderator', 'admin'],
    ['admin', 'super_admin'],
  ])(
    'should refuse a %s lifting a sanction by another %s or higher (rule 10)',
    async (actorRole, issuerRole) => {
      const { useCase, sanctions } = setup(muteBy('someone-else', issuerRole));

      await expect(
        useCase.execute({ actor: actorAs(actorRole, 'me'), sanctionId: 's-1' }),
      ).rejects.toThrow(CannotUndoDecisionException);
      expect(sanctions.lift).not.toHaveBeenCalled();
    },
  );

  it('should change nothing on an expired or lifted sanction (idempotent)', async () => {
    const expired = setup(muteBy('modo-1', 'moderator', -1));
    const lifted = setup(
      muteBy('modo-1', 'moderator', 24, { liftedAt: new Date() }),
    );

    await expired.useCase.execute({
      actor: actorAs('admin', 'a'),
      sanctionId: 's-1',
    });
    await lifted.useCase.execute({
      actor: actorAs('admin', 'a'),
      sanctionId: 's-1',
    });

    expect(expired.sanctions.lift).not.toHaveBeenCalled();
    expect(lifted.sanctions.lift).not.toHaveBeenCalled();
  });

  it('should log nothing when a concurrent request lifted it first', async () => {
    const { useCase, log } = setup(muteBy('modo-1', 'moderator'), false);

    await useCase.execute({
      actor: actorAs('moderator', 'modo-1'),
      sanctionId: 's-1',
    });

    expect(log.append).not.toHaveBeenCalled();
  });

  it('should answer not found for an unknown sanction', async () => {
    const { useCase } = setup(null);

    await expect(
      useCase.execute({ actor: actorAs('admin', 'a'), sanctionId: 'nope' }),
    ).rejects.toThrow(ResourceNotFoundException);
  });
});
