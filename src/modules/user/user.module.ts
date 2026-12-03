import { Module } from '@nestjs/common';
import { DrizzleSanctionRepository } from '../../infrastructure/orm/repositories/DrizzleSanction.repository';
import { DrizzleModeratedContentRepository } from '../../infrastructure/orm/repositories/DrizzleModeratedContent.repository';
import { DrizzleContentReportRepository } from '../../infrastructure/orm/repositories/DrizzleContentReport.repository';
import { UserController } from './user.controller';
import {
  BADGE_REPOSITORY,
  LEADERBOARD_REPOSITORY,
  PARKING_REPOSITORY,
  CONTENT_REPORT_REPOSITORY,
  SANCTION_REPOSITORY,
  MODERATED_CONTENT_REPOSITORY,
  USER_REPOSITORY,
} from '../../common/constants/injection-tokens.constants';
import { DrizzleUserRepository } from '../../infrastructure/orm/repositories/DrizzleUser.repository';
import { DrizzleBadgeRepository } from '../../infrastructure/orm/repositories/DrizzleBadge.repository';
import { DrizzleLeaderboardRepository } from '../../infrastructure/orm/repositories/DrizzleLeaderboard.repository';
import { DrizzleParkingRepository } from '../../infrastructure/orm/repositories/DrizzleParking.repository';
import { GetUserProfileUseCase } from '../../application/user/GetUserProfile.use-case';
import { GetLeaderboardUseCase } from '../../application/leaderboard/GetLeaderboard.use-case';
import { AwardPointsUseCase } from '../../application/points/AwardPoints.use-case';
import { CheckBadgesUseCase } from '../../application/badge/CheckBadges.use-case';
import { DeleteAccountUseCase } from '../../application/user/DeleteAccount.use-case';
import { UpdateProfileUseCase } from '../../application/user/UpdateProfile.use-case';
import { RefreshTokenCookie } from '../auth/RefreshTokenCookie';

@Module({
  controllers: [UserController],
  providers: [
    { provide: USER_REPOSITORY, useClass: DrizzleUserRepository },
    { provide: BADGE_REPOSITORY, useClass: DrizzleBadgeRepository },
    { provide: LEADERBOARD_REPOSITORY, useClass: DrizzleLeaderboardRepository },
    { provide: PARKING_REPOSITORY, useClass: DrizzleParkingRepository },
    {
      provide: CONTENT_REPORT_REPOSITORY,
      useClass: DrizzleContentReportRepository,
    },
    { provide: SANCTION_REPOSITORY, useClass: DrizzleSanctionRepository },
    {
      provide: MODERATED_CONTENT_REPOSITORY,
      useClass: DrizzleModeratedContentRepository,
    },
    GetUserProfileUseCase,
    GetLeaderboardUseCase,
    CheckBadgesUseCase,
    AwardPointsUseCase,
    DeleteAccountUseCase,
    UpdateProfileUseCase,
    RefreshTokenCookie,
  ],
  exports: [AwardPointsUseCase, CheckBadgesUseCase, GetLeaderboardUseCase],
})
export class UserModule {}
