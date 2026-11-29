import { Inject, Injectable } from '@nestjs/common';
import { VOTE_REPOSITORY } from '../../common/constants/injection-tokens.constants';
import type { VoteRepository } from '../gateway';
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
  ) {}

  /** Cancelling an upvote can take the parking to -5 too: the system report applies here as well. */
  async execute(request: CancelVoteRequest) {
    await this.flagDownvoted.applyVoteChange(request.parkingId, () =>
      this.voteRepository.cancelByParkingIdAndUserId(
        request.parkingId,
        request.userId,
      ),
    );
  }
}
