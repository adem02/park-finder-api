import type { SanctionRepository } from '../../../../src/application/gateway';
import { Sanction } from '../../../../src/domain/entities/Sanction';
import type { StoredRole } from '../../../../src/domain/types/role.types';

const HOUR = 60 * 60 * 1000;

/** A mute issued by `issuedBy` (a `issuedByRole` then), ending in `hoursLeft` hours. */
export const muteBy = (
  issuedBy: string,
  issuedByRole: StoredRole,
  hoursLeft = 24,
  options: { liftedAt?: Date; id?: string } = {},
): Sanction =>
  Sanction.reconstitute({
    id: options.id ?? 's-1',
    userId: 'target-1',
    type: 'mute',
    reason: 'Insultes',
    startsAt: new Date(Date.now() - HOUR),
    endsAt: new Date(Date.now() + hoursLeft * HOUR),
    issuedBy,
    issuedByRole,
    liftedAt: options.liftedAt ?? null,
    liftedBy: options.liftedAt ? 'someone' : null,
    liftReason: null,
  });

export const sanctionRepository = (
  overrides: Partial<jest.Mocked<SanctionRepository>> = {},
): jest.Mocked<SanctionRepository> => ({
  lockPerson: jest.fn().mockResolvedValue(undefined),
  findNotLifted: jest.fn().mockResolvedValue([]),
  insert: jest.fn().mockResolvedValue(undefined),
  findById: jest.fn().mockResolvedValue(null),
  lift: jest.fn().mockResolvedValue(true),
  findHistory: jest.fn().mockResolvedValue([]),
  ...overrides,
});
