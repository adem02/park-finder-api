import { Inject, Injectable } from '@nestjs/common';
import {
  CONTENT_REPORT_REPOSITORY,
  PARKING_REPOSITORY,
  TRANSACTION_RUNNER,
  VOTE_REPOSITORY,
} from '../../common/constants/injection-tokens.constants';
import type {
  ContentReportRepository,
  ParkingRepository,
  TransactionRunner,
  VoteRepository,
} from '../gateway';
import { ContentReport } from '../../domain/entities/ContentReport';
import { ParkingScoreVO } from '../../domain/value-objects/ParkingScore.vo';
import { UuidGenerator } from '../../common/utils/UuidGenerator';

/**
 * Wraps every vote change on a parking: when the change takes it to a net score of -5 or less
 * (a crossing, not every later downvote), the PlaceGratos account reports it. Hides nothing: the
 * team decides. A pending system report already there: nothing more.
 */
@Injectable()
export class FlagDownvotedParkingUseCase {
  constructor(
    @Inject(VOTE_REPOSITORY) private readonly votes: VoteRepository,
    @Inject(PARKING_REPOSITORY) private readonly parkings: ParkingRepository,
    @Inject(CONTENT_REPORT_REPOSITORY)
    private readonly reports: ContentReportRepository,
    @Inject(TRANSACTION_RUNNER) private readonly transaction: TransactionRunner,
  ) {}

  /**
   * Runs `change` (write, update or cancel a vote) and checks the crossing, in one transaction.
   * The parking row is locked first: two simultaneous vote changes on the same parking run one
   * after the other, so the second one reads a "before" score that includes the first. Without
   * the lock, two downvotes at -3 would each see -3 → -4 and the crossing to -5 would be missed.
   */
  async applyVoteChange(
    parkingId: string,
    change: () => Promise<void>,
  ): Promise<void> {
    await this.transaction.run(async () => {
      await this.parkings.lockForUpdate(parkingId);
      const scoreBefore = await this.scoreOf(parkingId);

      await change();

      const scoreAfter = await this.scoreOf(parkingId);
      if (!ParkingScoreVO.entersModeration(scoreBefore, scoreAfter)) return;

      await this.reports.file(
        ContentReport.downvotedParking({
          id: UuidGenerator.Generate(),
          parkingId,
          at: new Date(),
        }),
      );
    });
  }

  private async scoreOf(parkingId: string): Promise<ParkingScoreVO> {
    return ParkingScoreVO.fromVotes(
      await this.votes.findByParkingId(parkingId),
    );
  }
}
