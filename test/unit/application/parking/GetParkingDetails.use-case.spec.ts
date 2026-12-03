import { GetParkingDetailsUseCase } from '../../../../src/application/parking/GetParkingDetails.use-case';
import { ResourceNotFoundException } from '../../../../src/domain/exceptions/ResourceNotFound.exception';
import { Parking } from '../../../../src/domain/entities/Parking';
import { User } from '../../../../src/domain/entities/User';
import { PointsBalanceVO } from '../../../../src/domain/value-objects/PointsBalance.vo';
import { CoordinatesVO } from '../../../../src/domain/value-objects/Coordinates.vo';
import { AvailabilityReport } from '../../../../src/domain/entities/AvailabilityReport';
import { Vote } from '../../../../src/domain/entities/Vote';
import { VoteType } from '../../../../src/domain/types/vote.types';
import type { ParkingRepository } from '../../../../src/application/gateway/Parking.repository';
import type { AvailabilityRepository } from '../../../../src/application/gateway/Availability.repository';
import type { VoteRepository } from '../../../../src/application/gateway/Vote.repository';
import type { CommentRepository } from '../../../../src/application/gateway/Comment.repository';
import type { ParkingPhotoRepository } from '../../../../src/application/gateway/ParkingPhoto.repository';
import { ActorVO } from '../../../../src/domain/value-objects/Actor.vo';
import { RoleVO } from '../../../../src/domain/value-objects/Role.vo';
import { ResolveActorUseCase } from '../../../../src/application/auth/ResolveActor.use-case';
import { Comment } from '../../../../src/domain/entities/Comment';

const makeUser = (id = 'user-1', username = 'johndoe') =>
  User.reconstitute({
    id,
    username,
    pointsBalance: PointsBalanceVO.create(0),
    createdAt: new Date(),
  });

const makeParking = () =>
  Parking.reconstitute({
    id: 'parking-1',
    name: 'Parking Centrale',
    totalSpots: 50,
    photos: ['https://example.com/photo.jpg'],
    coordinates: CoordinatesVO.reconstruct(9.537, -13.6773),
    addedBy: makeUser(),
    createdAt: new Date(),
  });

const makeRecentReport = (availableSpots = 12) =>
  AvailabilityReport.create({
    id: 'report-1',
    parking: makeParking(),
    reportedBy: makeUser('reporter-1', 'reporter'),
    availableSpots,
    reportedAt: new Date(),
  });

const makeVote = (voteType: VoteType, userId = 'user-x') =>
  Vote.create({
    id: `vote-${userId}-${voteType}`,
    parking: makeParking(),
    votedBy: makeUser(userId, userId),
    voteType,
    createdAt: new Date(),
  });

const makeComment = (id = 'comment-1') =>
  Comment.create({
    id,
    content: 'Bon parking',
    parking: makeParking(),
    author: makeUser('author-1', 'author'),
    createdAt: new Date(),
  });

const makeParkingRepository = (
  overrides: Partial<jest.Mocked<ParkingRepository>> = {},
): jest.Mocked<ParkingRepository> => ({
  findById: jest.fn().mockResolvedValue(makeParking()),
  findNearBy: jest.fn(),
  findNearByWithDetails: jest.fn(),
  create: jest.fn(),
  findByUserId: jest.fn(),
  deleteById: jest.fn(),
  hasContributionsFromOthers: jest.fn(),
  lockForUpdate: jest.fn(),
  ...overrides,
});

const makeAvailabilityRepository = (
  overrides: Partial<jest.Mocked<AvailabilityRepository>> = {},
): jest.Mocked<AvailabilityRepository> => ({
  findLatestByParkingId: jest.fn().mockResolvedValue(null),
  findByParkingId: jest.fn().mockResolvedValue([]),
  create: jest.fn(),
  expireOld: jest.fn(),
  ...overrides,
});

const makeVoteRepository = (
  overrides: Partial<jest.Mocked<VoteRepository>> = {},
): jest.Mocked<VoteRepository> => ({
  findByParkingIdAndUserId: jest.fn().mockResolvedValue(null),
  findByParkingId: jest.fn().mockResolvedValue([]),
  create: jest.fn(),
  update: jest.fn(),
  countByParkingId: jest.fn().mockResolvedValue({ upvotes: 0, downvotes: 0 }),
  cancelByParkingIdAndUserId: jest.fn(),
  ...overrides,
});

const makeCommentRepository = (
  overrides: Partial<jest.Mocked<CommentRepository>> = {},
): jest.Mocked<CommentRepository> => ({
  findById: jest.fn(),
  findRecentByParkingId: jest.fn().mockResolvedValue([]),
  findPageByParkingId: jest.fn().mockResolvedValue([]),
  create: jest.fn(),
  ...overrides,
});

const makeUseCase = (
  overrides: {
    parking?: Partial<jest.Mocked<ParkingRepository>>;
    availability?: Partial<jest.Mocked<AvailabilityRepository>>;
    vote?: Partial<jest.Mocked<VoteRepository>>;
    comment?: Partial<jest.Mocked<CommentRepository>>;
    photos?: Partial<jest.Mocked<ParkingPhotoRepository>>;
  } = {},
) => {
  const parkingRepository = makeParkingRepository(overrides.parking);
  const availabilityRepository = makeAvailabilityRepository(
    overrides.availability,
  );
  const voteRepository = makeVoteRepository(overrides.vote);
  const commentRepository = makeCommentRepository(overrides.comment);
  const parkingPhotoRepository = {
    findByParkingId: jest.fn().mockResolvedValue([]),
    findById: jest.fn(),
    add: jest.fn(),
    remove: jest.fn(),
    ...overrides.photos,
  } as jest.Mocked<ParkingPhotoRepository>;
  const resolveActor = {
    execute: jest
      .fn()
      .mockResolvedValue(ActorVO.create('user-1', RoleVO.create(null))),
  } as unknown as ResolveActorUseCase;
  const useCase = new GetParkingDetailsUseCase(
    parkingRepository,
    availabilityRepository,
    voteRepository,
    commentRepository,
    parkingPhotoRepository,
    resolveActor,
  );
  return {
    useCase,
    parkingRepository,
    availabilityRepository,
    voteRepository,
    commentRepository,
    resolveActor: resolveActor as unknown as { execute: jest.Mock },
  };
};

describe('GetParkingDetailsUseCase', () => {
  describe('execute', () => {
    it('should return the parking when found', async () => {
      const parking = makeParking();
      const { useCase } = makeUseCase({
        parking: { findById: jest.fn().mockResolvedValue(parking) },
      });

      const result = await useCase.execute({ id: 'parking-1' });

      expect(result.parking).toBe(parking);
    });

    it('should call findById with the provided id', async () => {
      const { useCase, parkingRepository } = makeUseCase();

      await useCase.execute({ id: 'parking-1' });

      expect(parkingRepository.findById).toHaveBeenCalledWith('parking-1');
    });

    it('should throw ResourceNotFoundException when parking is not found', async () => {
      const { useCase } = makeUseCase({
        parking: { findById: jest.fn().mockResolvedValue(null) },
      });

      await expect(useCase.execute({ id: 'unknown-id' })).rejects.toThrow(
        ResourceNotFoundException,
      );
    });

    it('should include the parking id in the error message', async () => {
      const { useCase } = makeUseCase({
        parking: { findById: jest.fn().mockResolvedValue(null) },
      });

      await expect(useCase.execute({ id: 'unknown-id' })).rejects.toThrow(
        'unknown-id',
      );
    });

    it('should return null latestReport when no report exists', async () => {
      const { useCase } = makeUseCase();

      const result = await useCase.execute({ id: 'parking-1' });

      expect(result.latestReport).toBeNull();
    });

    it('should return the latest report when one exists', async () => {
      const report = makeRecentReport(8);
      const { useCase } = makeUseCase({
        availability: {
          findLatestByParkingId: jest.fn().mockResolvedValue(report),
        },
      });

      const result = await useCase.execute({ id: 'parking-1' });

      expect(result.latestReport).toBe(report);
    });

    it('should take the vote counts from the database, without loading the votes', async () => {
      const findByParkingId = jest.fn();
      const { useCase } = makeUseCase({
        vote: {
          countByParkingId: jest
            .fn()
            .mockResolvedValue({ upvotes: 2, downvotes: 1 }),
          findByParkingId,
        },
      });

      const result = await useCase.execute({ id: 'parking-1' });

      expect(result.voteCounts).toEqual({ upvotes: 2, downvotes: 1 });
      expect(findByParkingId).not.toHaveBeenCalled();
    });

    it('should read the parking and the actor together (one round trip)', async () => {
      let resolveParking: (value: Parking | null) => void = () => undefined;
      const findById = jest.fn(
        (_id: string) =>
          new Promise<Parking | null>((resolve) => (resolveParking = resolve)),
      );
      const { useCase, resolveActor } = makeUseCase({
        parking: { findById },
      });

      const pending = useCase.execute({ id: 'parking-1', userId: 'user-1' });
      // The actor is asked for before the parking has answered.
      expect(resolveActor.execute).toHaveBeenCalledWith({ userId: 'user-1' });
      resolveParking(makeParking());
      await pending;
    });

    it('should return the user vote when userId is provided', async () => {
      const userVote = makeVote(VoteType.UPVOTE, 'user-1');
      const { useCase, voteRepository } = makeUseCase({
        vote: {
          findByParkingIdAndUserId: jest.fn().mockResolvedValue(userVote),
        },
      });

      const result = await useCase.execute({
        id: 'parking-1',
        userId: 'user-1',
      });

      expect(voteRepository.findByParkingIdAndUserId).toHaveBeenCalledWith(
        'parking-1',
        'user-1',
      );
      expect(result.userVote).toBe(userVote);
    });

    it('should not query the user vote when no userId is provided', async () => {
      const { useCase, voteRepository } = makeUseCase();

      const result = await useCase.execute({ id: 'parking-1' });

      expect(voteRepository.findByParkingIdAndUserId).not.toHaveBeenCalled();
      expect(result.userVote).toBeNull();
    });

    it('should return the recent comments for the parking', async () => {
      const comments = [makeComment('c1'), makeComment('c2')];
      const { useCase, commentRepository } = makeUseCase({
        comment: {
          findById: jest.fn(),
          findRecentByParkingId: jest.fn().mockResolvedValue(comments),
        },
      });

      const result = await useCase.execute({ id: 'parking-1' });

      expect(commentRepository.findRecentByParkingId).toHaveBeenCalledWith(
        'parking-1',
        3,
        expect.objectContaining({ seesHidden: false }),
      );
      expect(result.recentComments).toBe(comments);
    });

    it('lists the photos and flags the ones the user posted', async () => {
      const { useCase } = makeUseCase({
        photos: {
          findByParkingId: jest.fn().mockResolvedValue([
            {
              id: 'ph-1',
              parkingId: 'parking-1',
              url: 'https://a.jpg',
              addedById: 'user-1',
              awardedPoints: 5,
              createdAt: new Date(),
              moderation: null,
            },
            {
              id: 'ph-2',
              parkingId: 'parking-1',
              url: 'https://b.jpg',
              addedById: 'other',
              awardedPoints: 5,
              createdAt: new Date(),
              moderation: null,
            },
          ]),
        },
      });

      const response = await useCase.execute({
        id: 'parking-1',
        userId: 'user-1',
      });

      expect(response.photoItems).toEqual([
        { id: 'ph-1', url: 'https://a.jpg', isMine: true, moderation: null },
        { id: 'ph-2', url: 'https://b.jpg', isMine: false, moderation: null },
      ]);
    });
  });
});
