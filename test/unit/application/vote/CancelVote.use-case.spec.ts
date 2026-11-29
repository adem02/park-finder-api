import { CancelVoteUseCase } from '../../../../src/application/vote/CancelVote.use-case';
import { ResourceNotFoundException } from '../../../../src/domain/exceptions/ResourceNotFound.exception';
import type { VoteRepository } from '../../../../src/application/gateway';
import { FlagDownvotedParkingUseCase } from '../../../../src/application/report/FlagDownvotedParking.use-case';
import type { TransactionRunner } from '../../../../src/application/gateway/TransactionRunner';
import { ParkingScoreVO } from '../../../../src/domain/value-objects/ParkingScore.vo';

const makeVoteRepository = (
  overrides: Partial<jest.Mocked<VoteRepository>> = {},
): jest.Mocked<VoteRepository> => ({
  findByParkingIdAndUserId: jest.fn(),
  findByParkingId: jest.fn(),
  create: jest.fn(),
  update: jest.fn(),
  cancelByParkingIdAndUserId: jest.fn().mockResolvedValue(undefined),
  ...overrides,
});

const makeFlagDownvoted = () =>
  ({
    scoreOf: jest.fn().mockResolvedValue(ParkingScoreVO.create(0, 0)),
    afterVoteChange: jest.fn().mockResolvedValue(undefined),
  }) as unknown as jest.Mocked<FlagDownvotedParkingUseCase>;

const immediateTransaction = (): jest.Mocked<TransactionRunner> => ({
  run: jest.fn((work: () => Promise<unknown>) => work()) as never,
});

const makeUseCase = (overrides: Partial<jest.Mocked<VoteRepository>> = {}) => {
  const voteRepository = makeVoteRepository(overrides);
  const flagDownvoted = makeFlagDownvoted();
  const transaction = immediateTransaction();
  const useCase = new CancelVoteUseCase(
    voteRepository,
    flagDownvoted,
    transaction,
  );
  return { useCase, voteRepository, flagDownvoted, transaction };
};

const validRequest = { parkingId: 'parking-1', userId: 'user-1' };

describe('CancelVoteUseCase', () => {
  describe('execute', () => {
    it('should check the moderation threshold with the score from before, in the same transaction', async () => {
      const { useCase, flagDownvoted, transaction } = makeUseCase();
      const before = ParkingScoreVO.create(1, 5);
      flagDownvoted.scoreOf.mockResolvedValue(before);

      await useCase.execute(validRequest);

      expect(transaction.run).toHaveBeenCalledTimes(1);
      expect(flagDownvoted.afterVoteChange).toHaveBeenCalledWith(
        'parking-1',
        before,
      );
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
