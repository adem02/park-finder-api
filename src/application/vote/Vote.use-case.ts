import { Inject, Injectable } from '@nestjs/common';
import {
  PARKING_REPOSITORY,
  TRANSACTION_RUNNER,
  USER_REPOSITORY,
  VOTE_REPOSITORY,
} from '../../common/constants/injection-tokens.constants';
import type {
  ParkingRepository,
  TransactionRunner,
  UserRepository,
  VoteRepository,
} from '../gateway';
import { FlagDownvotedParkingUseCase } from '../report/FlagDownvotedParking.use-case';
import { VoteType } from '../../domain/types/vote.types';
import { ResourceNotFoundException } from '../../domain/exceptions/ResourceNotFound.exception';
import { Vote } from '../../domain/entities/Vote';
import { UuidGenerator } from '../../common/utils/UuidGenerator';
import { AlreadyVotedException } from '../../domain/exceptions/AlreadyVoted.exception';
import { AwardPointsUseCase } from '../points/AwardPoints.use-case';

export interface VoteRequest {
  type: VoteType;
  userId: string;
  parkingId: string;
}

@Injectable()
export class VoteUseCase {
  constructor(
    @Inject(VOTE_REPOSITORY) private readonly voteRepository: VoteRepository,
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
    @Inject(PARKING_REPOSITORY) private readonly parkingRepo: ParkingRepository,
    private readonly awardPointsUseCase: AwardPointsUseCase,
    private readonly flagDownvoted: FlagDownvotedParkingUseCase,
    @Inject(TRANSACTION_RUNNER) private readonly transaction: TransactionRunner,
  ) {}

  async execute(request: VoteRequest) {
    const { userId, type, parkingId } = request;

    const [user, parking] = await Promise.all([
      this.userRepository.findById(userId),
      this.parkingRepo.findById(parkingId),
    ]);

    if (!user) {
      throw new ResourceNotFoundException(`User with id ${userId} not found`);
    }

    if (!parking) {
      throw new ResourceNotFoundException(
        `Parking with id ${parkingId} not found`,
      );
    }

    const vote = await this.voteRepository.findByParkingIdAndUserId(
      parkingId,
      userId,
    );
    if (vote && type === vote.voteType) {
      throw new AlreadyVotedException();
    }

    const scoreBefore = await this.flagDownvoted.scoreOf(parkingId);
    await this.transaction.run(async () => {
      if (vote) {
        await this.voteRepository.update(vote.change(type));
      } else {
        await this.voteRepository.create(
          Vote.create({
            id: UuidGenerator.Generate(),
            parking,
            votedBy: user,
            voteType: type,
            createdAt: new Date(),
          }),
        );
      }
      await this.flagDownvoted.afterVoteChange(parkingId, scoreBefore);
    });

    if (!vote) {
      await this.awardPointsUseCase.execute({
        userId,
        action: 'VOTE_CAST',
      });
    }
  }
}
