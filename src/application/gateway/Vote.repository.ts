import { Vote } from '../../domain/entities/Vote';

export interface VoteCounts {
  upvotes: number;
  downvotes: number;
}

export interface VoteRepository {
  findByParkingIdAndUserId(
    parkingId: string,
    userId: string,
  ): Promise<Vote | null>;
  findByParkingId(parkingId: string): Promise<Vote[]>;
  /** Counted by the database, without loading every vote row. */
  countByParkingId(parkingId: string): Promise<VoteCounts>;
  create(vote: Vote): Promise<void>;
  update(updatedVote: Vote): Promise<void>;
  cancelByParkingIdAndUserId(parkingId: string, userId: string): Promise<void>;
}
