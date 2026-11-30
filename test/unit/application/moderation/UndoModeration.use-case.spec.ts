import { UndoModerationUseCase } from '../../../../src/application/moderation/UndoModeration.use-case';
import type {
  ModeratedContent,
  ModeratedContentRepository,
  ModerationLog,
  UndoOutcome,
} from '../../../../src/application/gateway';
import type { TransactionRunner } from '../../../../src/application/gateway/TransactionRunner';
import type { StoredRole } from '../../../../src/domain/types/role.types';
import { CannotUndoDecisionException } from '../../../../src/domain/exceptions/CannotUndoDecision.exception';
import { ParkingPhotosFullException } from '../../../../src/domain/exceptions/ParkingPhotosFull.exception';
import { ResourceNotFoundException } from '../../../../src/domain/exceptions/ResourceNotFound.exception';
import { ActorVO } from '../../../../src/domain/value-objects/Actor.vo';
import { ModerationDecisionVO } from '../../../../src/domain/value-objects/ModerationDecision.vo';
import { RoleVO } from '../../../../src/domain/value-objects/Role.vo';

const PHOTO = { kind: 'photo', photoId: 'ph1' } as const;
const actorAs = (role: StoredRole, id: string) =>
  ActorVO.create(id, RoleVO.create(role));

/** A photo hidden by `decidedBy`, who was a `decidedByRole` at that moment. */
const hiddenBy = (
  decidedBy: string,
  decidedByRole: StoredRole,
): ModeratedContent => ({
  target: { kind: 'photo', parkingId: 'p1', photoId: 'ph1' },
  authorId: 'author-1',
  decision: ModerationDecisionVO.reconstitute({
    decidedBy,
    decidedByRole,
    decidedAt: new Date(),
    reason: 'spam',
    note: null,
  }),
});

const setup = (
  content: ModeratedContent | null,
  outcome: UndoOutcome = 'undone',
) => {
  const contents = {
    find: jest.fn().mockResolvedValue(content),
    applyDecision: jest.fn(),
    undoDecision: jest.fn().mockResolvedValue(outcome),
    findDecidedContentsOf: jest.fn(),
  } as jest.Mocked<ModeratedContentRepository>;
  const log: jest.Mocked<ModerationLog> = { append: jest.fn() };
  const transaction: jest.Mocked<TransactionRunner> = {
    run: jest.fn((work: () => Promise<unknown>) => work()) as never,
  };
  return {
    useCase: new UndoModerationUseCase(contents, log, transaction),
    contents,
    log,
  };
};

describe('UndoModerationUseCase', () => {
  it('should let the decision’s author restore it, and log who had hidden it', async () => {
    const { useCase, contents, log } = setup(hiddenBy('modo-1', 'moderator'));

    await useCase.execute({
      actor: actorAs('moderator', 'modo-1'),
      target: PHOTO,
      reason: 'Erreur de ma part',
    });

    expect(contents.undoDecision).toHaveBeenCalledWith(PHOTO, 3);
    expect(log.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'photo.restored',
        reason: 'Erreur de ma part',
        metadata: { parkingId: 'p1', decidedBy: 'modo-1' },
      }),
    );
  });

  it('should let a higher rank than the decision’s author restore it', async () => {
    const { useCase, contents } = setup(hiddenBy('modo-1', 'moderator'));

    await useCase.execute({
      actor: actorAs('admin', 'admin-1'),
      target: PHOTO,
    });

    expect(contents.undoDecision).toHaveBeenCalled();
  });

  it.each<[StoredRole, StoredRole]>([
    ['moderator', 'moderator'],
    ['moderator', 'admin'],
    ['admin', 'super_admin'],
  ])(
    'should refuse a %s undoing a decision by another %s or higher (rule 10)',
    async (actorRole, decidedByRole) => {
      const { useCase, contents } = setup(
        hiddenBy('someone-else', decidedByRole),
      );

      await expect(
        useCase.execute({ actor: actorAs(actorRole, 'me'), target: PHOTO }),
      ).rejects.toThrow(CannotUndoDecisionException);
      expect(contents.undoDecision).not.toHaveBeenCalled();
    },
  );

  it('should judge by the rank the decision’s author had when deciding, not today', async () => {
    // modo-1 decided as a moderator and has since lost the role: still a moderator's decision.
    const { useCase } = setup(hiddenBy('modo-1', 'moderator'));

    await expect(
      useCase.execute({ actor: actorAs('moderator', 'modo-2'), target: PHOTO }),
    ).rejects.toThrow(CannotUndoDecisionException);
  });

  it('should answer 409 when the parking already shows 3 photos, and log nothing', async () => {
    const { useCase, log } = setup(hiddenBy('modo-1', 'moderator'), 'no_room');

    await expect(
      useCase.execute({ actor: actorAs('moderator', 'modo-1'), target: PHOTO }),
    ).rejects.toThrow(ParkingPhotosFullException);
    expect(log.append).not.toHaveBeenCalled();
  });

  it('should change nothing on a visible content, or one restored concurrently', async () => {
    const visible = { ...hiddenBy('modo-1', 'moderator'), decision: null };
    const first = setup(visible);
    const second = setup(hiddenBy('modo-1', 'moderator'), 'not_moderated');

    await first.useCase.execute({
      actor: actorAs('admin', 'a'),
      target: PHOTO,
    });
    await second.useCase.execute({
      actor: actorAs('admin', 'a'),
      target: PHOTO,
    });

    expect(first.contents.undoDecision).not.toHaveBeenCalled();
    expect(second.log.append).not.toHaveBeenCalled();
  });

  it('should answer not found for a missing content', async () => {
    const { useCase } = setup(null);

    await expect(
      useCase.execute({ actor: actorAs('admin', 'a'), target: PHOTO }),
    ).rejects.toThrow(ResourceNotFoundException);
  });
});
