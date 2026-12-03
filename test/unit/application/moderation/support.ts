import type { CapabilityRepository } from '../../../../src/application/gateway/Capability.repository';
import type { ModerationLog } from '../../../../src/application/gateway/ModerationLog.repository';
import type { SanctionRepository } from '../../../../src/application/gateway/Sanction.repository';
import type { TransactionRunner } from '../../../../src/application/gateway/TransactionRunner';
import type { UserRepository } from '../../../../src/application/gateway/User.repository';
import type { UserRoleRepository } from '../../../../src/application/gateway/UserRole.repository';
import { Sanction } from '../../../../src/domain/entities/Sanction';
import { User } from '../../../../src/domain/entities/User';
import { ActorVO } from '../../../../src/domain/value-objects/Actor.vo';
import { PointsBalanceVO } from '../../../../src/domain/value-objects/PointsBalance.vo';
import { RoleVO } from '../../../../src/domain/value-objects/Role.vo';

export const makeUser = (id = 'target-1', username = 'karim') =>
  User.reconstitute({
    id,
    username,
    pointsBalance: PointsBalanceVO.create(0),
    createdAt: new Date('2026-11-01'),
  });

export const actorWith = (role: string | null, userId = 'actor-1') =>
  ActorVO.create(userId, RoleVO.create(role));

/** Runs the work right away: what the use case does inside the transaction stays visible. */
export const immediateTransaction = (): jest.Mocked<TransactionRunner> => ({
  run: jest.fn((work: () => Promise<unknown>) => work()) as never,
});

export const makeDependencies = (
  options: {
    target?: User | null;
    targetRole?: string | null;
    writeSucceeds?: boolean;
    superAdminCount?: number;
    /** Sanctions not lifted for the target (a mute in force blocks an appointment, D7). */
    targetSanctions?: Sanction[];
    /** What the capability write answers. */
    capabilityGrant?: 'written' | 'unchanged' | 'not_admin';
    capabilityRevoked?: boolean;
  } = {},
) => {
  const users = {
    findById: jest
      .fn()
      .mockResolvedValue(
        options.target === undefined ? makeUser() : options.target,
      ),
  } as unknown as jest.Mocked<UserRepository>;
  const roles: jest.Mocked<UserRoleRepository> = {
    findRoleOf: jest
      .fn()
      .mockResolvedValue(RoleVO.create(options.targetRole ?? null)),
    grant: jest.fn().mockResolvedValue(options.writeSucceeds ?? true),
    grantReplacing: jest.fn().mockResolvedValue(options.writeSucceeds ?? true),
    replace: jest.fn().mockResolvedValue(options.writeSucceeds ?? true),
    countWithRole: jest.fn().mockResolvedValue(options.superAdminCount ?? 2),
    revoke: jest.fn().mockResolvedValue(options.writeSucceeds ?? true),
  };
  const log: jest.Mocked<ModerationLog> = {
    append: jest.fn().mockResolvedValue(undefined),
  };
  const sanctions = {
    lockPerson: jest.fn().mockResolvedValue(undefined),
    findNotLifted: jest.fn().mockResolvedValue(options.targetSanctions ?? []),
  } as unknown as jest.Mocked<SanctionRepository>;
  const capabilities: jest.Mocked<CapabilityRepository> = {
    findInForce: jest.fn().mockResolvedValue([]),
    findInForceFor: jest.fn().mockResolvedValue(new Map()),
    grant: jest.fn().mockResolvedValue(options.capabilityGrant ?? 'written'),
    revoke: jest.fn().mockResolvedValue(options.capabilityRevoked ?? true),
  };
  const transaction = immediateTransaction();

  return { users, roles, sanctions, capabilities, log, transaction };
};

/** A mute issued an hour ago on the target, for `duration`. */
export const muteOnTarget = (duration: '24h' | 'indefinite' = '24h') =>
  Sanction.mute({
    id: 'sanction-1',
    userId: 'target-1',
    issuer: actorWith('admin', 'admin-9'),
    duration,
    reason: 'Insultes',
    at: new Date(Date.now() - 3_600_000),
  });
