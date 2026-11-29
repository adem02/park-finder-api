import { Inject, Injectable } from '@nestjs/common';
import {
  TRANSACTION_RUNNER,
  VOTE_REPOSITORY,
} from '../../common/constants/injection-tokens.constants';
import type { TransactionRunner, VoteRepository } from '../gateway';
import { FlagDownvotedParkingUseCase } from '../report/FlagDownvotedParking.use-case';

export interface CancelVoteRequest {
  parkingId: string;
  userId: string;
}

@Injectable()
export class CancelVoteUseCase {
  constructor(
    @Inject(VOTE_REPOSITORY) private voteRepository: VoteRepository,
    private readonly flagDownvoted: FlagDownvotedParkingUseCase,
    @Inject(TRANSACTION_RUNNER) private readonly transaction: TransactionRunner,
  ) {}

  /** Cancelling an upvote can take the parking to -5 too: the system report applies here as well. */
  async execute(request: CancelVoteRequest) {
    const scoreBefore = await this.flagDownvoted.scoreOf(request.parkingId);
    await this.transaction.run(async () => {
      await this.voteRepository.cancelByParkingIdAndUserId(
        request.parkingId,
        request.userId,
      );
      await this.flagDownvoted.afterVoteChange(request.parkingId, scoreBefore);
    });
  }
}
