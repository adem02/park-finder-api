import { DismissReportsUseCase } from '../../../../src/application/moderation/DismissReports.use-case';
import type {
  ContentReportRepository,
  ModerationLog,
} from '../../../../src/application/gateway';
import type { TransactionRunner } from '../../../../src/application/gateway/TransactionRunner';
import type { ContentReportTarget } from '../../../../src/domain/types/content-report.types';
import type { StoredRole } from '../../../../src/domain/types/role.types';
import { CannotModerateSelfException } from '../../../../src/domain/exceptions/CannotModerateSelf.exception';
import { InsufficientRankException } from '../../../../src/domain/exceptions/InsufficientRank.exception';
import { InvalidReportSelectionException } from '../../../../src/domain/exceptions/InvalidReportSelection.exception';
import { ReportsAlreadyHandledException } from '../../../../src/domain/exceptions/ReportsAlreadyHandled.exception';
import { ResourceNotFoundException } from '../../../../src/domain/exceptions/ResourceNotFound.exception';
import { ActorVO } from '../../../../src/domain/value-objects/Actor.vo';
import { RoleVO } from '../../../../src/domain/value-objects/Role.vo';

const COMMENT: ContentReportTarget = {
  kind: 'comment',
  parkingId: 'p1',
  commentId: 'c1',
};
const moderator = ActorVO.create('modo-1', RoleVO.create('moderator'));

const authorOf = (
  role: StoredRole | null,
  id = 'author-1',
): { target: ContentReportTarget; author: { id: string; role: RoleVO } } => ({
  target: COMMENT,
  author: { id, role: RoleVO.create(role) },
});

const setup = (
  options: {
    targets?: ReturnType<typeof authorOf>[];
    dismissed?: string[];
  } = {},
) => {
  const reports = {
    findTargetsOf: jest
      .fn()
      .mockResolvedValue(options.targets ?? [authorOf(null)]),
    dismiss: jest.fn().mockResolvedValue(options.dismissed ?? ['r1', 'r2']),
  } as unknown as jest.Mocked<ContentReportRepository>;
  const log: jest.Mocked<ModerationLog> = { append: jest.fn() };
  const transaction: jest.Mocked<TransactionRunner> = {
    run: jest.fn((work: () => Promise<unknown>) => work()) as never,
  };
  return {
    useCase: new DismissReportsUseCase(reports, log, transaction),
    reports,
    log,
    transaction,
  };
};

describe('DismissReportsUseCase', () => {
  it('should dismiss the chosen reports and log the ones actually dismissed, in one transaction', async () => {
    const { useCase, reports, log, transaction } = setup({ dismissed: ['r1'] });

    await useCase.execute({
      actor: moderator,
      reportIds: ['r1', 'r2'],
      reason: 'Rien d’anormal',
    });

    expect(transaction.run).toHaveBeenCalledTimes(1);
    expect(reports.dismiss).toHaveBeenCalledWith(
      COMMENT,
      ['r1', 'r2'],
      'modo-1',
      expect.any(Date),
    );
    expect(log.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'reports.dismissed',
        targetType: 'comment',
        targetId: 'c1',
        reason: 'Rien d’anormal',
        metadata: { parkingId: 'p1', reportIds: 'r1', count: '1' },
      }),
    );
  });

  it.each([[[]], [Array.from({ length: 51 }, (_, n) => `r${n}`)]])(
    'should refuse an empty or oversized selection (%#)',
    async (reportIds) => {
      const { useCase, reports } = setup();

      await expect(
        useCase.execute({ actor: moderator, reportIds }),
      ).rejects.toThrow(InvalidReportSelectionException);
      expect(reports.findTargetsOf).not.toHaveBeenCalled();
    },
  );

  it('should refuse a report listed twice', async () => {
    const { useCase } = setup();

    await expect(
      useCase.execute({ actor: moderator, reportIds: ['r1', 'r1'] }),
    ).rejects.toThrow(InvalidReportSelectionException);
  });

  it('should answer not found when none of the reports exists', async () => {
    const { useCase } = setup({ targets: [] });

    await expect(
      useCase.execute({ actor: moderator, reportIds: ['nope'] }),
    ).rejects.toThrow(ResourceNotFoundException);
  });

  it('should refuse reports about several contents (one decision, one content)', async () => {
    const other = {
      ...authorOf(null),
      target: { kind: 'parking', parkingId: 'p2' } as const,
    };
    const { useCase, reports } = setup({ targets: [authorOf(null), other] });

    await expect(
      useCase.execute({ actor: moderator, reportIds: ['r1', 'r9'] }),
    ).rejects.toThrow(InvalidReportSelectionException);
    expect(reports.dismiss).not.toHaveBeenCalled();
  });

  it.each([['moderator'], ['admin'], ['super_admin']] as const)(
    'should refuse a moderator on content by a %s (rank)',
    async (role) => {
      const { useCase, reports } = setup({ targets: [authorOf(role)] });

      await expect(
        useCase.execute({ actor: moderator, reportIds: ['r1'] }),
      ).rejects.toThrow(InsufficientRankException);
      expect(reports.dismiss).not.toHaveBeenCalled();
    },
  );

  it('should refuse reports about one’s own content', async () => {
    const { useCase } = setup({ targets: [authorOf(null, 'modo-1')] });

    await expect(
      useCase.execute({ actor: moderator, reportIds: ['r1'] }),
    ).rejects.toThrow(CannotModerateSelfException);
  });

  it('should refuse a super-admin on a super-admin’s content (read-only in the queue)', async () => {
    const superAdmin = ActorVO.create('sa-1', RoleVO.create('super_admin'));
    const { useCase } = setup({ targets: [authorOf('super_admin', 'sa-2')] });

    await expect(
      useCase.execute({ actor: superAdmin, reportIds: ['r1'] }),
    ).rejects.toThrow(InsufficientRankException);
  });

  it('should answer 409 and log nothing when someone else handled them first', async () => {
    const { useCase, log } = setup({ dismissed: [] });

    await expect(
      useCase.execute({ actor: moderator, reportIds: ['r1'] }),
    ).rejects.toThrow(ReportsAlreadyHandledException);
    expect(log.append).not.toHaveBeenCalled();
  });
});
