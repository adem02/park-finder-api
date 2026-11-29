import {
  MODERATION_THRESHOLD,
  VERIFIED_THRESHOLD,
} from '../constants/parking.constants';
import { InvalidParkingScoreException } from '../exceptions/InvalidParkingScore.exception';

export class ParkingScoreVO {
  private constructor(
    readonly upvotes: number,
    readonly downvotes: number,
  ) {}

  static create(upvotes: number, downvotes: number): ParkingScoreVO {
    if (upvotes < 0)
      throw new InvalidParkingScoreException('Upvotes cannot be negative.');
    if (downvotes < 0)
      throw new InvalidParkingScoreException('Downvotes cannot be negative.');

    return new ParkingScoreVO(upvotes, downvotes);
  }

  static fromVotes(votes: ReadonlyArray<{ voteType: string }>): ParkingScoreVO {
    const upvotes = votes.filter((vote) => vote.voteType === 'UPVOTE').length;
    return ParkingScoreVO.create(upvotes, votes.length - upvotes);
  }

  /** True when going from `before` to `after` crosses into moderation (net score -5 or less). */
  static entersModeration(
    before: ParkingScoreVO,
    after: ParkingScoreVO,
  ): boolean {
    return !before.needsModeration && after.needsModeration;
  }

  get netScore(): number {
    return this.upvotes - this.downvotes;
  }

  get needsModeration(): boolean {
    return this.netScore <= MODERATION_THRESHOLD;
  }

  get isVerified(): boolean {
    return this.netScore > VERIFIED_THRESHOLD;
  }
}
