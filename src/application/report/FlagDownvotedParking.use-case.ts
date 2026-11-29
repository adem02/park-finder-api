import { Inject, Injectable } from '@nestjs/common';
import {
  CONTENT_REPORT_REPOSITORY,
  VOTE_REPOSITORY,
} from '../../common/constants/injection-tokens.constants';
import type { ContentReportRepository, VoteRepository } from '../gateway';
import { ContentReport } from '../../domain/entities/ContentReport';
import { ParkingScoreVO } from '../../domain/value-objects/ParkingScore.vo';
import { UuidGenerator } from '../../common/utils/UuidGenerator';

/**
 * Called by the vote use cases around a vote change: when the change takes the parking to a net
 * score of -5 or less (a crossing, not every later downvote), the PlaceGratos account reports it.
 * Hides nothing: the team decides. A pending system report already there: nothing more.
 */
@Injectable()
export class FlagDownvotedParkingUseCase {
  constructor(
    @Inject(VOTE_REPOSITORY) private readonly votes: VoteRepository,
    @Inject(CONTENT_REPORT_REPOSITORY)
    private readonly reports: ContentReportRepository,
  ) {}

  /** The score before the vote change, to compare with the one after it. */
  async scoreOf(parkingId: string): Promise<ParkingScoreVO> {
    return ParkingScoreVO.fromVotes(
      await this.votes.findByParkingId(parkingId),
    );
  }

  async afterVoteChange(
    parkingId: string,
    scoreBefore: ParkingScoreVO,
  ): Promise<void> {
    const scoreAfter = await this.scoreOf(parkingId);
    if (!ParkingScoreVO.entersModeration(scoreBefore, scoreAfter)) return;

    await this.reports.file(
      ContentReport.downvotedParking({
        id: UuidGenerator.Generate(),
        parkingId,
        at: new Date(),
      }),
    );
  }
}
