import { Inject, Injectable } from '@nestjs/common';
import {
  BADGE_REPOSITORY,
  CONTENT_REPORT_REPOSITORY,
  LEADERBOARD_REPOSITORY,
  PARKING_REPOSITORY,
  USER_REPOSITORY,
} from '../../common/constants/injection-tokens.constants';
import type {
  BadgeRepository,
  ContentReportRepository,
  LeaderboardRepository,
  ParkingRepository,
  UserRepository,
} from '../gateway';
import { ResolveActorUseCase } from '../auth/ResolveActor.use-case';
import { ActorVO } from '../../domain/value-objects/Actor.vo';
import { ModerationPolicy } from '../../domain/policies/ModerationPolicy';
import { ResourceNotFoundException } from '../../domain/exceptions/ResourceNotFound.exception';
import { User } from '../../domain/entities/User';
import { Badge } from '../../domain/entities/Badge';
import { UserStats } from '../../domain/types/user.types';
import { ParkingWithScore } from '../../domain/types/parking.types';
import {
  UserRankInfo,
  getCurrentYearMonth,
} from '../../domain/types/leaderboard.types';

export interface GetUserProfileRequest {
  userId: string;
}

export interface GetUserProfileResponse {
  user: User;
  actor: ActorVO;
  stats: UserStats;
  badges: Badge[];
  rank: UserRankInfo | null;
  recentParkings: ParkingWithScore[];
  /** Team only (permission reports.review): contents in their queue they may decide on. */
  pendingReports: number | null;
}

const RECENT_PARKINGS_LIMIT = 5;

@Injectable()
export class GetUserProfileUseCase {
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepository,
    @Inject(BADGE_REPOSITORY)
    private readonly badgeRepository: BadgeRepository,
    @Inject(LEADERBOARD_REPOSITORY)
    private readonly leaderboardRepository: LeaderboardRepository,
    @Inject(PARKING_REPOSITORY)
    private readonly parkingRepository: ParkingRepository,
    @Inject(CONTENT_REPORT_REPOSITORY)
    private readonly contentReportRepository: ContentReportRepository,
    private readonly resolveActor: ResolveActorUseCase,
  ) {}

  async execute(
    request: GetUserProfileRequest,
  ): Promise<GetUserProfileResponse> {
    const { userId } = request;

    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw new ResourceNotFoundException(`User with id ${userId} not found`);
    }

    const [stats, badges, rank, recentParkings, actor] = await Promise.all([
      this.userRepository.findStatsByUserId(userId),
      this.badgeRepository.findByUserId(userId),
      this.leaderboardRepository.getUserRankInfo(userId, getCurrentYearMonth()),
      this.parkingRepository.findByUserId(userId),
      this.resolveActor.execute({ userId }),
    ]);

    // Same scope as the queue itself: only what this person may act on is counted.
    const pendingReports = actor.can('reports.review')
      ? await this.contentReportRepository.countPendingContents(
          ModerationPolicy.queueScope(actor).actionableAuthorRoles,
        )
      : null;

    return {
      user,
      actor,
      stats,
      badges,
      rank,
      recentParkings: recentParkings.slice(0, RECENT_PARKINGS_LIMIT),
      pendingReports,
    };
  }
}
