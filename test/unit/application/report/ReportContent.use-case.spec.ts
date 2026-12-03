import { ReportContentUseCase } from '../../../../src/application/report/ReportContent.use-case';
import type {
  CommentRepository,
  ContentReportRepository,
  ParkingPhotoRepository,
  ParkingRepository,
} from '../../../../src/application/gateway';
import { Comment } from '../../../../src/domain/entities/Comment';
import { Parking } from '../../../../src/domain/entities/Parking';
import { User } from '../../../../src/domain/entities/User';
import { AlreadyReportedException } from '../../../../src/domain/exceptions/AlreadyReported.exception';
import { CannotReportOwnContentException } from '../../../../src/domain/exceptions/CannotReportOwnContent.exception';
import { ResourceNotFoundException } from '../../../../src/domain/exceptions/ResourceNotFound.exception';
import { ModerationDecisionVO } from '../../../../src/domain/value-objects/ModerationDecision.vo';
import { PointsBalanceVO } from '../../../../src/domain/value-objects/PointsBalance.vo';

const userWith = (id: string) =>
  User.reconstitute({
    id,
    username: `user-${id}`,
    pointsBalance: PointsBalanceVO.create(0),
    createdAt: new Date(),
  });

const parkingBy = (authorId: string, id = 'p-1') =>
  Parking.placeholder(id, userWith(authorId));

const commentBy = (authorId: string, parkingId = 'p-1') =>
  Comment.create({
    id: 'c-1',
    content: 'Payant maintenant',
    parking: Parking.placeholder(parkingId, userWith('someone')),
    author: userWith(authorId),
    createdAt: new Date(),
  });

const setup = (
  options: { fileResult?: boolean; parking?: Parking | null } = {},
) => {
  const parkings = {
    findById: jest
      .fn()
      .mockResolvedValue(
        options.parking === undefined ? parkingBy('author') : options.parking,
      ),
  } as unknown as jest.Mocked<ParkingRepository>;
  const comments = {
    findById: jest.fn().mockResolvedValue(commentBy('author')),
  } as unknown as jest.Mocked<CommentRepository>;
  const photos = {
    findById: jest.fn().mockResolvedValue({
      id: 'ph-1',
      parkingId: 'p-1',
      url: 'https://example.com/a.jpg',
      addedById: 'author',
      awardedPoints: 5,
      createdAt: new Date(),
      moderation: null,
    }),
  } as unknown as jest.Mocked<ParkingPhotoRepository>;
  const reports: jest.Mocked<ContentReportRepository> = {
    file: jest.fn().mockResolvedValue(options.fileResult ?? true),
    findQueue: jest.fn(),
    countPendingContents: jest.fn(),
    findTargetsOf: jest.fn(),
    dismiss: jest.fn(),
    closePending: jest.fn(),
  };
  const useCase = new ReportContentUseCase(parkings, comments, photos, reports);
  return { useCase, parkings, comments, photos, reports };
};

describe('ReportContentUseCase', () => {
  it('should file a report on a parking', async () => {
    const { useCase, reports } = setup();

    await useCase.execute({
      reporterId: 'reporter',
      target: { kind: 'parking', parkingId: 'p-1' },
      reason: 'paying',
    });

    const [report] = reports.file.mock.calls[0];
    expect(report.reporterId).toBe('reporter');
    expect(report.target).toEqual({ kind: 'parking', parkingId: 'p-1' });
    expect(report.reason).toBe('paying');
  });

  it('should file a report on a comment of this parking', async () => {
    const { useCase, reports } = setup();

    await useCase.execute({
      reporterId: 'reporter',
      target: { kind: 'comment', parkingId: 'p-1', commentId: 'c-1' },
      reason: 'inappropriate',
    });

    expect(reports.file).toHaveBeenCalledTimes(1);
  });

  it('should file a report on a photo of this parking', async () => {
    const { useCase, reports } = setup();

    await useCase.execute({
      reporterId: 'reporter',
      target: { kind: 'photo', parkingId: 'p-1', photoId: 'ph-1' },
      reason: 'personal_data',
    });

    expect(reports.file).toHaveBeenCalledTimes(1);
  });

  it('should refuse your own parking, comment or photo', async () => {
    const { useCase, reports } = setup();
    const targets = [
      { kind: 'parking', parkingId: 'p-1' },
      { kind: 'comment', parkingId: 'p-1', commentId: 'c-1' },
      { kind: 'photo', parkingId: 'p-1', photoId: 'ph-1' },
    ] as const;

    for (const target of targets) {
      await expect(
        useCase.execute({
          reporterId: 'author',
          target,
          reason: target.kind === 'parking' ? 'paying' : 'spam',
        }),
      ).rejects.toThrow(CannotReportOwnContentException);
    }
    expect(reports.file).not.toHaveBeenCalled();
  });

  it('should answer not found for an unknown parking', async () => {
    const { useCase } = setup({ parking: null });

    await expect(
      useCase.execute({
        reporterId: 'reporter',
        target: { kind: 'parking', parkingId: 'nope' },
        reason: 'paying',
      }),
    ).rejects.toThrow(ResourceNotFoundException);
  });

  it('should answer not found for a comment of another parking', async () => {
    const { useCase, comments } = setup();
    comments.findById.mockResolvedValue(commentBy('author', 'other-parking'));

    await expect(
      useCase.execute({
        reporterId: 'reporter',
        target: { kind: 'comment', parkingId: 'p-1', commentId: 'c-1' },
        reason: 'spam',
      }),
    ).rejects.toThrow(ResourceNotFoundException);
  });

  it('should answer not found for a photo of another parking, or an unknown one', async () => {
    const { useCase, photos } = setup();
    photos.findById.mockResolvedValueOnce(null);

    await expect(
      useCase.execute({
        reporterId: 'reporter',
        target: { kind: 'photo', parkingId: 'p-1', photoId: 'ph-x' },
        reason: 'spam',
      }),
    ).rejects.toThrow(ResourceNotFoundException);
  });

  it('should answer not found for a hidden comment or photo (the team already decided)', async () => {
    const { useCase, comments, photos } = setup();
    const decision = ModerationDecisionVO.reconstitute({
      decidedBy: 'modo',
      decidedByRole: 'moderator',
      decidedAt: new Date(),
      reason: 'spam',
      note: null,
    });
    comments.findById.mockResolvedValue(
      Comment.create({
        id: 'c-1',
        content: 'Masqué',
        parking: Parking.placeholder('p-1', userWith('someone')),
        author: userWith('author'),
        createdAt: new Date(),
        moderation: decision,
      }),
    );
    photos.findById.mockResolvedValue({
      id: 'ph-1',
      parkingId: 'p-1',
      url: 'https://example.com/a.jpg',
      addedById: 'author',
      awardedPoints: 5,
      createdAt: new Date(),
      moderation: decision,
    });

    await expect(
      useCase.execute({
        reporterId: 'reporter',
        target: { kind: 'comment', parkingId: 'p-1', commentId: 'c-1' },
        reason: 'spam',
      }),
    ).rejects.toThrow(ResourceNotFoundException);
    await expect(
      useCase.execute({
        reporterId: 'reporter',
        target: { kind: 'photo', parkingId: 'p-1', photoId: 'ph-1' },
        reason: 'spam',
      }),
    ).rejects.toThrow(ResourceNotFoundException);
  });

  it('should refuse a second report while the first is pending', async () => {
    const { useCase } = setup({ fileResult: false });

    await expect(
      useCase.execute({
        reporterId: 'reporter',
        target: { kind: 'parking', parkingId: 'p-1' },
        reason: 'paying',
      }),
    ).rejects.toThrow(AlreadyReportedException);
  });
});
