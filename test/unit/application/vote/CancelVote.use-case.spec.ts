import { CancelVoteUseCase } from '../../../../src/application/vote/CancelVote.use-case';
import { ResourceNotFoundException } from '../../../../src/domain/exceptions/ResourceNotFound.exception';
import type { VoteRepository } from '../../../../src/application/gateway';
import { FlagDownvotedParkingUseCase } from '../../../../src/application/report/FlagDownvotedParking.use-case';

const makeVoteRepository = (
  overrides: Partial<jest.Mocked<VoteRepository>> = {},
): jest.Mocked<VoteRepository> => ({
  findByParkingIdAndUserId: jest.fn(),
  findByParkingId: jest.fn(),
  create: jest.fn(),
  update: jest.fn(),
  countByParkingId: jest.fn().mockResolvedValue({ upvotes: 0, downvotes: 0 }),
  cancelByParkingIdAndUserId: jest.fn().mockResolvedValue(undefined),
  ...overrides,
});

/** Runs the vote change at once: the lock, the transaction and the threshold are tested in its own spec. */
const makeFlagDownvoted = () =>
  ({
    applyVoteChange: jest.fn(
      (_parkingId: string, change: () => Promise<void>) => change(),
    ),
  }) as unknown as jest.Mocked<FlagDownvotedParkingUseCase>;

const makeUseCase = (overrides: Partial<jest.Mocked<VoteRepository>> = {}) => {
  const voteRepository = makeVoteRepository(overrides);
  const flagDownvoted = makeFlagDownvoted();
  const useCase = new CancelVoteUseCase(voteRepository, flagDownvoted);
  return { useCase, voteRepository, flagDownvoted };
};

const validRequest = { parkingId: 'parking-1', userId: 'user-1' };

describe('CancelVoteUseCase', () => {
  describe('execute', () => {
    it('should cancel the vote through the threshold check of its parking', async () => {
      const { useCase, flagDownvoted, voteRepository } = makeUseCase();
      flagDownvoted.applyVoteChange.mockImplementationOnce(() =>
        Promise.resolve(),
      );

      await useCase.execute(validRequest);

      expect(flagDownvoted.applyVoteChange).toHaveBeenCalledWith(
        'parking-1',
        expect.any(Function),
      );
      // Not cancelled outside the change handed to the check.
      expect(voteRepository.cancelByParkingIdAndUserId).not.toHaveBeenCalled();
    });

    it('should call cancelByParkingIdAndUserId with correct ids', async () => {
      const { useCase, voteRepository } = makeUseCase();

      await useCase.execute(validRequest);

      expect(voteRepository.cancelByParkingIdAndUserId).toHaveBeenCalledWith(
        validRequest.parkingId,
        validRequest.userId,
      );
    });

    it('should propagate ResourceNotFoundException when vote does not exist', async () => {
      const { useCase } = makeUseCase({
        cancelByParkingIdAndUserId: jest
          .fn()
          .mockRejectedValue(new ResourceNotFoundException('Vote not found')),
      });

      await expect(useCase.execute(validRequest)).rejects.toThrow(
        ResourceNotFoundException,
      );
    });

    it('should propagate unexpected errors from the repository', async () => {
      const { useCase } = makeUseCase({
        cancelByParkingIdAndUserId: jest
          .fn()
          .mockRejectedValue(new Error('DB error')),
      });

      await expect(useCase.execute(validRequest)).rejects.toThrow('DB error');
    });
  });
});
