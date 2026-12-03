import { Inject, Injectable } from '@nestjs/common';
import {
  BADGE_REPOSITORY,
  CONTENT_REPORT_REPOSITORY,
  LEADERBOARD_REPOSITORY,
  MODERATED_CONTENT_REPOSITORY,
  SANCTION_REPOSITORY,
  PARKING_REPOSITORY,
  USER_REPOSITORY,
} from '../../common/constants/injection-tokens.constants';
import type {
  BadgeRepository,
  ContentReportRepository,
  LeaderboardRepository,
  ModeratedContent,
  ModeratedContentRepository,
  SanctionRepository,
  ParkingRepository,
  UserRepository,
} from '../gateway';
import { ResolveActorUseCase } from '../auth/ResolveActor.use-case';
import { ActorVO } from '../../domain/value-objects/Actor.vo';
import { ModerationPolicy } from '../../domain/policies/ModerationPolicy';
import { ResourceNotFoundException } from '../../domain/exceptions/ResourceNotFound.exception';
import { User } from '../../domain/entities/User';
import { Badge } from '../../domain/entities/Badge';
import { Sanction } from '../../domain/entities/Sanction';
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
  /**
   * The person's "Modération" panel, deduced from what exists (no notification table): their
   * sanctions shown to them, and the decisions on their own contents.
   */
  moderation: { sanctions: Sanction[]; decisions: ModeratedContent[] };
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
    @Inject(SANCTION_REPOSITORY)
    private readonly sanctionRepository: SanctionRepository,
    @Inject(MODERATED_CONTENT_REPOSITORY)
    private readonly moderatedContentRepository: ModeratedContentRepository,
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

    // Everything that does not depend on the role, read together (audit Slow 4G, lot 3).
    const [stats, badges, rank, recentParkings, actor, notLifted, decisions] =
      await Promise.all([
        this.userRepository.findStatsByUserId(userId),
        this.badgeRepository.findByUserId(userId),
        this.leaderboardRepository.getUserRankInfo(
          userId,
          getCurrentYearMonth(),
        ),
        this.parkingRepository.findByUserId(userId, RECENT_PARKINGS_LIMIT),
        this.resolveActor.execute({ userId }),
        this.sanctionRepository.findNotLifted(userId),
        this.moderatedContentRepository.findDecidedContentsOf(userId),
      ]);

    // Same scope as the queue itself: only what this person may act on is counted.
    const pendingReports = actor.can('reports.review')
      ? await this.contentReportRepository.countPendingContents(
          ModerationPolicy.queueScope(actor).actionableAuthorRoles,
        )
      : null;

    const now = new Date();

    return {
      user,
      actor,
      stats,
      badges,
      rank,
      recentParkings: recentParkings.slice(0, RECENT_PARKINGS_LIMIT),
      pendingReports,
      moderation: {
        sanctions: notLifted.filter((sanction) =>
          sanction.isShownToTheirTarget(now),
        ),
        decisions,
      },
    };
  }
}
