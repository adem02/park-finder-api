import { Module } from '@nestjs/common';
import {
  CONTENT_REPORT_REPOSITORY,
  MODERATED_CONTENT_REPOSITORY,
  MODERATION_LOG,
  SANCTION_REPOSITORY,
  USER_REPOSITORY,
  MODERATION_OVERVIEW_REPOSITORY,
  MODERATION_LOG_READER,
} from '../../common/constants/injection-tokens.constants';
import { GetParkingModerationUseCase } from '../../application/moderation/GetParkingModeration.use-case';
import { ListActiveMutesUseCase } from '../../application/sanction/ListActiveMutes.use-case';
import { DrizzleModerationOverviewRepository } from '../../infrastructure/orm/repositories/DrizzleModerationOverview.repository';
import { IssueSanctionUseCase } from '../../application/sanction/IssueSanction.use-case';
import { LiftSanctionUseCase } from '../../application/sanction/LiftSanction.use-case';
import { ListUserSanctionsUseCase } from '../../application/sanction/ListUserSanctions.use-case';
import { DrizzleSanctionRepository } from '../../infrastructure/orm/repositories/DrizzleSanction.repository';
import { DrizzleUserRepository } from '../../infrastructure/orm/repositories/DrizzleUser.repository';
import { ModerateContentUseCase } from '../../application/moderation/ModerateContent.use-case';
import { UndoModerationUseCase } from '../../application/moderation/UndoModeration.use-case';
import { DrizzleModeratedContentRepository } from '../../infrastructure/orm/repositories/DrizzleModeratedContent.repository';
import { DismissReportsUseCase } from '../../application/moderation/DismissReports.use-case';
import { ListReportQueueUseCase } from '../../application/moderation/ListReportQueue.use-case';
import { DrizzleContentReportRepository } from '../../infrastructure/orm/repositories/DrizzleContentReport.repository';
import { DrizzleModerationLog } from '../../infrastructure/orm/repositories/DrizzleModerationLog.repository';
import { ListModerationLogUseCase } from '../../application/moderation/ListModerationLog.use-case';
import { DrizzleModerationLogReader } from '../../infrastructure/orm/repositories/DrizzleModerationLogReader.repository';
import { ModerationController } from './moderation.controller';

/** Team routes under /moderation. TRANSACTION_RUNNER and USER_ROLE_REPOSITORY come from CommonModule. */
@Module({
  controllers: [ModerationController],
  providers: [
    {
      provide: CONTENT_REPORT_REPOSITORY,
      useClass: DrizzleContentReportRepository,
    },
    { provide: MODERATION_LOG, useClass: DrizzleModerationLog },
    {
      provide: MODERATED_CONTENT_REPOSITORY,
      useClass: DrizzleModeratedContentRepository,
    },
    ListReportQueueUseCase,
    DismissReportsUseCase,
    ModerateContentUseCase,
    UndoModerationUseCase,
    { provide: SANCTION_REPOSITORY, useClass: DrizzleSanctionRepository },
    { provide: USER_REPOSITORY, useClass: DrizzleUserRepository },
    IssueSanctionUseCase,
    LiftSanctionUseCase,
    ListUserSanctionsUseCase,
    {
      provide: MODERATION_OVERVIEW_REPOSITORY,
      useClass: DrizzleModerationOverviewRepository,
    },
    GetParkingModerationUseCase,
    ListActiveMutesUseCase,
    { provide: MODERATION_LOG_READER, useClass: DrizzleModerationLogReader },
    ListModerationLogUseCase,
  ],
})
export class ModerationModule {}
