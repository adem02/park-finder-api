import { Module } from '@nestjs/common';
import { DrizzleSanctionRepository } from '../../infrastructure/orm/repositories/DrizzleSanction.repository';
import { EnsureNotMutedUseCase } from '../../application/sanction/EnsureNotMuted.use-case';
import { AddNewParkingUseCase } from '../../application/parking/AddNewParking.use-case';
import {
  AVAILABILITY_REPOSITORY,
  COMMENT_REPOSITORY,
  CONTENT_REPORT_REPOSITORY,
  SANCTION_REPOSITORY,
  LEADERBOARD_REPOSITORY,
  PARKING_PHOTO_REPOSITORY,
  PARKING_REPOSITORY,
  STORAGE_SERVICE,
  USER_REPOSITORY,
  VOTE_REPOSITORY,
} from '../../common/constants/injection-tokens.constants';
import { DrizzleParkingRepository } from '../../infrastructure/orm/repositories/DrizzleParking.repository';
import { DrizzleUserRepository } from '../../infrastructure/orm/repositories/DrizzleUser.repository';
import { CloudinaryStorageService } from '../../infrastructure/cloudinary/CloudinaryStorage.service';
import { ParkingController } from './parking.controller';
import { MulterModule } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { GetParkingDetailsUseCase } from '../../application/parking/GetParkingDetails.use-case';
import { FindNearbyParkingsUseCase } from '../../application/parking/FindNearbyParkings.use-case';
import { DrizzleAvailabilityRepository } from '../../infrastructure/orm/repositories/DrizzleAvailability.repository';
import { ReportAvailabilityUseCase } from '../../application/report/ReportAvailability.use-case';
import { DrizzleVoteRepository } from '../../infrastructure/orm/repositories/DrizzleVote.repository';
import { VoteUseCase } from '../../application/vote/Vote.use-case';
import { CancelVoteUseCase } from '../../application/vote/CancelVote.use-case';
import { CommentParkingUseCase } from '../../application/comment/CommentParking.use-case';
import { ListParkingCommentsUseCase } from '../../application/comment/ListParkingComments.use-case';
import { DrizzleCommentRepository } from '../../infrastructure/orm/repositories/DrizzleComment.repository';
import { UserModule } from '../user/user.module';
import { DeleteParkingUseCase } from '../../application/parking/DeleteParking.use-case';
import { AddParkingPhotosUseCase } from '../../application/parking/AddParkingPhotos.use-case';
import { RemoveParkingPhotoUseCase } from '../../application/parking/RemoveParkingPhoto.use-case';
import { DrizzleParkingPhotoRepository } from '../../infrastructure/orm/repositories/DrizzleParkingPhoto.repository';
import { DrizzleLeaderboardRepository } from '../../infrastructure/orm/repositories/DrizzleLeaderboard.repository';

import { ProblemReportController } from './problem-report.controller';
import { DrizzleContentReportRepository } from '../../infrastructure/orm/repositories/DrizzleContentReport.repository';
import { ReportContentUseCase } from '../../application/report/ReportContent.use-case';
import { FlagDownvotedParkingUseCase } from '../../application/report/FlagDownvotedParking.use-case';

@Module({
  imports: [
    MulterModule.register({
      storage: memoryStorage(),
    }),
    UserModule,
  ],
  controllers: [ParkingController, ProblemReportController],
  providers: [
    {
      provide: STORAGE_SERVICE,
      useClass: CloudinaryStorageService,
    },
    {
      provide: PARKING_REPOSITORY,
      useClass: DrizzleParkingRepository,
    },
    {
      provide: USER_REPOSITORY,
      useClass: DrizzleUserRepository,
    },
    {
      provide: AVAILABILITY_REPOSITORY,
      useClass: DrizzleAvailabilityRepository,
    },
    {
      provide: VOTE_REPOSITORY,
      useClass: DrizzleVoteRepository,
    },
    {
      provide: COMMENT_REPOSITORY,
      useClass: DrizzleCommentRepository,
    },
    { provide: LEADERBOARD_REPOSITORY, useClass: DrizzleLeaderboardRepository },
    AddNewParkingUseCase,
    DeleteParkingUseCase,
    {
      provide: PARKING_PHOTO_REPOSITORY,
      useClass: DrizzleParkingPhotoRepository,
    },
    AddParkingPhotosUseCase,
    RemoveParkingPhotoUseCase,
    GetParkingDetailsUseCase,
    FindNearbyParkingsUseCase,
    ReportAvailabilityUseCase,
    VoteUseCase,
    CancelVoteUseCase,
    CommentParkingUseCase,
    ListParkingCommentsUseCase,
    {
      provide: CONTENT_REPORT_REPOSITORY,
      useClass: DrizzleContentReportRepository,
    },
    ReportContentUseCase,
    FlagDownvotedParkingUseCase,
    { provide: SANCTION_REPOSITORY, useClass: DrizzleSanctionRepository },
    EnsureNotMutedUseCase,
  ],
})
export class ParkingModule {}
