import { ModerateContentUseCase } from '../../../../src/application/moderation/ModerateContent.use-case';
import type {
  ContentReportRepository,
  ModeratedContent,
  ModeratedContentRepository,
  ModerationLog,
  UserRoleRepository,
} from '../../../../src/application/gateway';
import type { TransactionRunner } from '../../../../src/application/gateway/TransactionRunner';
import type { StoredRole } from '../../../../src/domain/types/role.types';
import { CannotModerateSelfException } from '../../../../src/domain/exceptions/CannotModerateSelf.exception';
import { InsufficientRankException } from '../../../../src/domain/exceptions/InsufficientRank.exception';
import { InvalidModerationDecisionException } from '../../../../src/domain/exceptions/InvalidModerationDecision.exception';
import { ResourceNotFoundException } from '../../../../src/domain/exceptions/ResourceNotFound.exception';
import { ActorVO } from '../../../../src/domain/value-objects/Actor.vo';
import { ModerationDecisionVO } from '../../../../src/domain/value-objects/ModerationDecision.vo';
import { RoleVO } from '../../../../src/domain/value-objects/Role.vo';

const moderator = ActorVO.create('modo-1', RoleVO.create('moderator'));
const COMMENT = { kind: 'comment', commentId: 'c1' } as const;

const contentBy = (
  authorId = 'author-1',
  hidden = false,
): ModeratedContent => ({
  target: { kind: 'comment', parkingId: 'p1', commentId: 'c1' },
  authorId,
  decision: hidden
    ? ModerationDecisionVO.forContentItem({
        actor: moderator,
        reason: 'spam',
        at: new Date(),
      })
    : null,
});

const setup = (
  options: {
    content?: ModeratedContent | null;
    authorRole?: StoredRole | null;
    hides?: boolean;
  } = {},
) => {
  const contents = {
    find: jest
      .fn()
      .mockResolvedValue(
        options.content === undefined ? contentBy() : options.content,
      ),
    applyDecision: jest.fn().mockResolvedValue(options.hides ?? true),
    undoDecision: jest.fn(),
    findDecidedContentsOf: jest.fn(),
  } as jest.Mocked<ModeratedContentRepository>;
  const roles = {
    findRoleOf: jest
      .fn()
      .mockResolvedValue(RoleVO.create(options.authorRole ?? null)),
  } as unknown as jest.Mocked<UserRoleRepository>;
  const reports = {
    closePending: jest.fn().mockResolvedValue(2),
  } as unknown as jest.Mocked<ContentReportRepository>;
  const log: jest.Mocked<ModerationLog> = { append: jest.fn() };
  const transaction: jest.Mocked<TransactionRunner> = {
    run: jest.fn((work: () => Promise<unknown>) => work()) as never,
  };
  return {
    useCase: new ModerateContentUseCase(
      contents,
      roles,
      reports,
      log,
      transaction,
    ),
    contents,
    reports,
    log,
    transaction,
  };
};

describe('ModerateContentUseCase', () => {
  it('should hide, close the pending reports and log, in one transaction', async () => {
    const { useCase, contents, reports, log, transaction } = setup();

    await useCase.execute({
      actor: moderator,
      target: COMMENT,
      reason: 'inappropriate',
      note: 'Insulte',
    });

    expect(transaction.run).toHaveBeenCalledTimes(1);
    const [, decision] = contents.applyDecision.mock.calls[0];
    expect(decision).toMatchObject({
      decidedBy: 'modo-1',
      decidedByRole: 'moderator',
      reason: 'inappropriate',
      note: 'Insulte',
    });
    expect(reports.closePending).toHaveBeenCalledWith(
      { kind: 'comment', parkingId: 'p1', commentId: 'c1' },
      'modo-1',
      decision.decidedAt,
    );
    expect(log.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'comment.hidden',
        metadata: expect.objectContaining({ closedReports: '2' }) as unknown,
      }),
    );
  });

  it('should mark a parking "à vérifier" with a parking reason, and log it as flagged', async () => {
    const parking: ModeratedContent = {
      target: { kind: 'parking', parkingId: 'p1' },
      authorId: 'author-1',
      decision: null,
    };
    const { useCase, contents, reports, log } = setup({ content: parking });

    await useCase.execute({
      actor: moderator,
      target: { kind: 'parking', parkingId: 'p1' },
      reason: 'paying',
      note: 'Panneau payant',
    });

    expect(contents.applyDecision.mock.calls[0][1].reason).toBe('paying');
    expect(reports.closePending).toHaveBeenCalledWith(
      { kind: 'parking', parkingId: 'p1' },
      'modo-1',
      expect.any(Date),
    );
    expect(log.append).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'parking.flagged', targetId: 'p1' }),
    );
  });

  it('should refuse a comment reason on a parking', async () => {
    const { useCase } = setup({
      content: {
        target: { kind: 'parking', parkingId: 'p1' },
        authorId: 'author-1',
        decision: null,
      },
    });

    await expect(
      useCase.execute({
        actor: moderator,
        target: { kind: 'parking', parkingId: 'p1' },
        reason: 'spam',
      }),
    ).rejects.toThrow(InvalidModerationDecisionException);
  });

  it('should answer not found for a missing content', async () => {
    const { useCase } = setup({ content: null });

    await expect(
      useCase.execute({ actor: moderator, target: COMMENT, reason: 'spam' }),
    ).rejects.toThrow(ResourceNotFoundException);
  });

  it.each(['moderator', 'admin', 'super_admin'] as const)(
    'should refuse a moderator on content by a %s (rank), writing nothing',
    async (role) => {
      const { useCase, contents, log } = setup({ authorRole: role });

      await expect(
        useCase.execute({ actor: moderator, target: COMMENT, reason: 'spam' }),
      ).rejects.toThrow(InsufficientRankException);
      expect(contents.applyDecision).not.toHaveBeenCalled();
      expect(log.append).not.toHaveBeenCalled();
    },
  );

  it('should refuse hiding one’s own content', async () => {
    const { useCase } = setup({ content: contentBy('modo-1') });

    await expect(
      useCase.execute({ actor: moderator, target: COMMENT, reason: 'spam' }),
    ).rejects.toThrow(CannotModerateSelfException);
  });

  it('should refuse a bad reason before writing anything', async () => {
    const { useCase, transaction } = setup();

    await expect(
      useCase.execute({ actor: moderator, target: COMMENT, reason: 'other' }),
    ).rejects.toThrow(InvalidModerationDecisionException);
    expect(transaction.run).not.toHaveBeenCalled();
  });

  it('should change nothing on a content already hidden (idempotent)', async () => {
    const { useCase, transaction } = setup({
      content: contentBy('author-1', true),
    });

    await useCase.execute({
      actor: moderator,
      target: COMMENT,
      reason: 'spam',
    });

    expect(transaction.run).not.toHaveBeenCalled();
  });

  it('should close nothing and log nothing when a concurrent request hid it first', async () => {
    const { useCase, reports, log } = setup({ hides: false });

    await useCase.execute({
      actor: moderator,
      target: COMMENT,
      reason: 'spam',
    });

    expect(reports.closePending).not.toHaveBeenCalled();
    expect(log.append).not.toHaveBeenCalled();
  });
});
