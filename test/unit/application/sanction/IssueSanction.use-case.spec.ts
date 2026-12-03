import { IssueSanctionUseCase } from '../../../../src/application/sanction/IssueSanction.use-case';
import type {
  ModerationLog,
  SanctionRepository,
  UserRepository,
  UserRoleRepository,
} from '../../../../src/application/gateway';
import type { TransactionRunner } from '../../../../src/application/gateway/TransactionRunner';
import { User } from '../../../../src/domain/entities/User';
import type { StoredRole } from '../../../../src/domain/types/role.types';
import { AlreadyMutedException } from '../../../../src/domain/exceptions/AlreadyMuted.exception';
import { CannotModerateSelfException } from '../../../../src/domain/exceptions/CannotModerateSelf.exception';
import { InsufficientRankException } from '../../../../src/domain/exceptions/InsufficientRank.exception';
import { InvalidSanctionException } from '../../../../src/domain/exceptions/InvalidSanction.exception';
import { MuteDurationNotAllowedException } from '../../../../src/domain/exceptions/MuteDurationNotAllowed.exception';
import { ResourceNotFoundException } from '../../../../src/domain/exceptions/ResourceNotFound.exception';
import { ActorVO } from '../../../../src/domain/value-objects/Actor.vo';
import { PointsBalanceVO } from '../../../../src/domain/value-objects/PointsBalance.vo';
import { RoleVO } from '../../../../src/domain/value-objects/Role.vo';
import { muteBy, sanctionRepository } from './support';

const moderator = ActorVO.create('modo-1', RoleVO.create('moderator'));

const userWith = (id: string, username = 'cible') =>
  User.reconstitute({
    id,
    username,
    pointsBalance: PointsBalanceVO.create(0),
    createdAt: new Date(),
  });

const setup = (
  options: {
    target?: User | null;
    targetRole?: StoredRole | null;
    sanctions?: Partial<jest.Mocked<SanctionRepository>>;
  } = {},
) => {
  const users = {
    findById: jest
      .fn()
      .mockResolvedValue(
        options.target === undefined ? userWith('target-1') : options.target,
      ),
  } as unknown as jest.Mocked<UserRepository>;
  const roles = {
    findRoleOf: jest
      .fn()
      .mockResolvedValue(RoleVO.create(options.targetRole ?? null)),
  } as unknown as jest.Mocked<UserRoleRepository>;
  const sanctions = sanctionRepository(options.sanctions);
  const log: jest.Mocked<ModerationLog> = { append: jest.fn() };
  const transaction: jest.Mocked<TransactionRunner> = {
    run: jest.fn((work: () => Promise<unknown>) => work()) as never,
  };
  return {
    useCase: new IssueSanctionUseCase(
      users,
      roles,
      sanctions,
      log,
      transaction,
    ),
    sanctions,
    log,
    transaction,
  };
};

describe('IssueSanctionUseCase', () => {
  it('should mute: lock the person, write the sanction and its log entry, in one transaction', async () => {
    const { useCase, sanctions, log, transaction } = setup();

    const { id } = await useCase.execute({
      actor: moderator,
      targetUserId: 'target-1',
      type: 'mute',
      duration: '7d',
      reason: 'Insultes',
    });

    expect(transaction.run).toHaveBeenCalledTimes(1);
    expect(sanctions.lockPerson).toHaveBeenCalledWith('target-1');
    const [written] = sanctions.insert.mock.calls[0];
    expect(written).toMatchObject({ id, type: 'mute', userId: 'target-1' });
    expect(log.append).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'user.muted', targetId: 'target-1' }),
    );
  });

  it('should warn someone already muted (a warning does not count as a mute)', async () => {
    const { useCase, sanctions } = setup({
      sanctions: {
        findNotLifted: jest.fn().mockResolvedValue([muteBy('m', 'moderator')]),
      },
    });

    await useCase.execute({
      actor: moderator,
      targetUserId: 'target-1',
      type: 'warning',
      reason: 'Rappel',
    });

    expect(sanctions.insert).toHaveBeenCalled();
  });

  it('should refuse a second mute while one is in force (409), writing nothing', async () => {
    const { useCase, sanctions, log } = setup({
      sanctions: {
        findNotLifted: jest.fn().mockResolvedValue([muteBy('m', 'moderator')]),
      },
    });

    await expect(
      useCase.execute({
        actor: moderator,
        targetUserId: 'target-1',
        type: 'mute',
        duration: '24h',
        reason: 'Encore',
      }),
    ).rejects.toThrow(AlreadyMutedException);
    expect(sanctions.insert).not.toHaveBeenCalled();
    expect(log.append).not.toHaveBeenCalled();
  });

  it('should mute again once the previous mute has expired', async () => {
    const { useCase, sanctions } = setup({
      sanctions: {
        findNotLifted: jest
          .fn()
          .mockResolvedValue([muteBy('m', 'moderator', -1)]),
      },
    });

    await useCase.execute({
      actor: moderator,
      targetUserId: 'target-1',
      type: 'mute',
      duration: '24h',
      reason: 'Récidive',
    });

    expect(sanctions.insert).toHaveBeenCalled();
  });

  it.each(['30d', 'indefinite'] as const)(
    'should refuse a moderator a %s mute (beyond the 7-day cap)',
    async (duration) => {
      const { useCase, transaction } = setup();

      await expect(
        useCase.execute({
          actor: moderator,
          targetUserId: 'target-1',
          type: 'mute',
          duration,
          reason: 'x',
        }),
      ).rejects.toThrow(MuteDurationNotAllowedException);
      expect(transaction.run).not.toHaveBeenCalled();
    },
  );

  it.each(['moderator', 'admin', 'super_admin'] as const)(
    'should refuse a moderator sanctioning a %s (rank)',
    async (role) => {
      const { useCase } = setup({ targetRole: role });

      await expect(
        useCase.execute({
          actor: moderator,
          targetUserId: 'target-1',
          type: 'warning',
          reason: 'x',
        }),
      ).rejects.toThrow(InsufficientRankException);
    },
  );

  it('should refuse sanctioning oneself', async () => {
    const { useCase } = setup({ target: userWith('modo-1') });

    await expect(
      useCase.execute({
        actor: moderator,
        targetUserId: 'modo-1',
        type: 'warning',
        reason: 'x',
      }),
    ).rejects.toThrow(CannotModerateSelfException);
  });

  it.each([
    ['missing', null],
    ['the system account', userWith('system-placegratos', 'PlaceGratos')],
    ['a deleted account', userWith('d-1', 'compte-supprime-0123456789ab')],
  ])(
    'should answer not found for %s (never sanctioned: rule 12)',
    async (_label, target) => {
      const { useCase } = setup({ target });

      await expect(
        useCase.execute({
          actor: moderator,
          targetUserId: 'x',
          type: 'warning',
          reason: 'x',
        }),
      ).rejects.toThrow(ResourceNotFoundException);
    },
  );

  it('should refuse an empty reason before writing anything', async () => {
    const { useCase, transaction } = setup();

    await expect(
      useCase.execute({
        actor: moderator,
        targetUserId: 'target-1',
        type: 'warning',
        reason: ' ',
      }),
    ).rejects.toThrow(InvalidSanctionException);
    expect(transaction.run).not.toHaveBeenCalled();
  });
});
